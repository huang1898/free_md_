using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

namespace Inkstone
{
    public sealed class Document
    {
        public string path, text, stamp, encoding, eol;
        internal Encoding codec;
        internal string original;
    }

    public sealed class ConflictException : IOException
    {
        public ConflictException() : base("文件已被其他程序修改或删除。请重新载入、另存为，或确认覆盖。") { }
    }

    internal static class Disk
    {
        const int MaxBytes = 32 * 1024 * 1024;
        static readonly Encoding Utf8 = new UTF8Encoding(false, true);
        static readonly Encoding[] UnicodeFormats = {
            new UTF32Encoding(false, true, true), new UTF32Encoding(true, true, true),
            new UTF8Encoding(true, true), new UnicodeEncoding(false, true, true),
            new UnicodeEncoding(true, true, true)
        };
        static readonly HashSet<string> TextExtensions = new HashSet<string>(
            ".md .markdown .mdown .mkdn .mkd .mdwn .mdtxt .mdtext .rmd .qmd .txt .text".Split(' '),
            StringComparer.OrdinalIgnoreCase);
        static readonly HashSet<string> ImageExtensions = new HashSet<string>(
            ".png .jpg .jpeg .gif .bmp .webp .svg .ico .avif .jfif .apng".Split(' '),
            StringComparer.OrdinalIgnoreCase);

        static string Stamp(byte[] data)
        {
            using (var sha = SHA256.Create()) return Convert.ToBase64String(sha.ComputeHash(data));
        }

        static byte[] Bytes(string path)
        {
            using (var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (file.Length > MaxBytes) throw new InvalidDataException("文档超过 32 MB，无法安全编辑。");
                var bytes = new byte[(int)file.Length];
                for (int i = 0; i < bytes.Length; )
                {
                    int n = file.Read(bytes, i, bytes.Length - i);
                    if (n == 0) throw new EndOfStreamException("读取文档时文件发生变化。");
                    i += n;
                }
                return bytes;
            }
        }

        static string Normalize(string text) { return text.Replace("\r\n", "\n").Replace('\r', '\n'); }

        static string LineEnding(string raw)
        {
            int crlf = 0, lf = 0, cr = 0;
            for (int i = 0; i < raw.Length; i++)
            {
                if (raw[i] == '\n') lf++;
                else if (raw[i] == '\r')
                {
                    if (i + 1 < raw.Length && raw[i + 1] == '\n') { crlf++; i++; }
                    else cr++;
                }
            }
            return crlf >= lf && crlf >= cr ? "CRLF" : lf >= cr ? "LF" : "CR";
        }

        static Document Decode(string path, byte[] data)
        {
            var codec = UnicodeFormats.FirstOrDefault(enc => {
                var preamble = enc.GetPreamble();
                return data.Take(preamble.Length).SequenceEqual(preamble);
            }) ?? Utf8;
            int skip = codec.GetPreamble().Length;
            string raw;
            try { raw = codec.GetString(data, skip, data.Length - skip); }
            catch (DecoderFallbackException)
            {
                if (skip != 0) throw new InvalidDataException("文件内容与声明的 Unicode 编码不符。");
                codec = Encoding.GetEncoding(54936, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback);
                try
                {
                    raw = codec.GetString(data);
                    if (!data.SequenceEqual(codec.GetBytes(raw))) throw new InvalidDataException("无法无损解码该文档。");
                }
                catch (ArgumentException) { throw new InvalidDataException("无法识别文档编码，请先转换为 UTF-8。"); }
            }
            if (raw.IndexOf('\0') >= 0 || raw.Any(ch => ch < ' ' && "\r\n\t\f".IndexOf(ch) < 0))
                throw new InvalidDataException("文件包含二进制数据，无法作为 Markdown 打开。");
            string name = codec.WebName.ToUpperInvariant();
            if (codec.CodePage == 1200 || codec.CodePage == 1201) name = "UTF-16 " + (codec.CodePage == 1200 ? "LE" : "BE");
            if (codec.CodePage == 12000 || codec.CodePage == 12001) name = "UTF-32 " + (codec.CodePage == 12000 ? "LE" : "BE");
            return new Document { path = path, text = Normalize(raw), original = raw, stamp = Stamp(data),
                encoding = name + (skip > 0 ? " BOM" : ""), codec = codec, eol = LineEnding(raw) };
        }

        public static Document Read(string path)
        {
            path = Path.GetFullPath(path);
            return Decode(path, Bytes(path));
        }

        // Keep each existing line break on one-for-one edits, including mixed CRLF and LF files.
        static string RestoreEndings(string text, Document previous)
        {
            string newline = previous == null || previous.eol == "CRLF" ? "\r\n" : previous.eol == "CR" ? "\r" : "\n";
            if (previous == null) return text.Replace("\n", newline);
            if (text == previous.text) return previous.original;
            string raw = previous.original;
            if (raw.IndexOf('\r') < 0 && newline == "\n") return text;
            if (previous.text.Replace("\n", newline) == raw) return text.Replace("\n", newline);
            int prefix = 0, suffix = 0;
            string[] before = previous.text.Split('\n'), after = text.Split('\n');
            int count = Math.Min(before.Length, after.Length);
            while (prefix < count && before[prefix] == after[prefix]) prefix++;
            while (suffix < count - prefix && before[before.Length - suffix - 1] == after[after.Length - suffix - 1]) suffix++;
            var breaks = new List<string>();
            for (int i = 0; i < raw.Length; i++)
            {
                if (raw[i] == '\n') breaks.Add("\n");
                else if (raw[i] == '\r')
                {
                    if (i + 1 < raw.Length && raw[i + 1] == '\n') { breaks.Add("\r\n"); i++; }
                    else breaks.Add("\r");
                }
            }
            var output = new StringBuilder();
            for (int i = 0; i < after.Length; i++)
            {
                output.Append(after[i]);
                if (i == after.Length - 1) break;
                int index = i >= after.Length - suffix ? i + before.Length - after.Length :
                    i < prefix || before.Length == after.Length ? i : -1;
                string separator = index >= 0 && index < breaks.Count ? breaks[index] : newline;
                // Deleting the text between a bare CR and LF must still leave two breaks.
                if (separator == "\n" && output.Length > 0 && output[output.Length-1] == '\r') output.Append('\r');
                output.Append(separator);
            }
            return output.ToString();
        }

        public static Document Save(string path, string text, string expectedStamp, bool force)
        {
            path = Path.GetFullPath(path);
            bool exists = File.Exists(path);
            byte[] prior = exists ? Bytes(path) : null;
            string stamp = exists ? Stamp(prior) : null;
            if (!force && stamp != (String.IsNullOrEmpty(expectedStamp) ? null : expectedStamp)) throw new ConflictException();
            Document previous = exists ? Decode(path, prior) : null;
            Encoding codec = exists ? previous.codec : Utf8;
            string normalized = Normalize(text);
            string raw = RestoreEndings(normalized, previous);
            byte[] preamble = codec.GetPreamble(), data;
            try
            {
                int length = codec.GetByteCount(raw);
                if (length > MaxBytes - preamble.Length) throw new InvalidDataException("文档超过 32 MB，请分开保存。");
                data = new byte[preamble.Length + length];
                preamble.CopyTo(data, 0);
                codec.GetBytes(raw, 0, raw.Length, data, preamble.Length);
            }
            catch (EncoderFallbackException) { throw new InvalidDataException("原编码无法表示部分字符，请另存为 UTF-8。"); }
            var result = Decode(path, data);
            if (result.text != normalized) throw new InvalidDataException("保存会导致字符损失，请另存为 UTF-8。");
            if (exists && result.stamp == stamp) return result;
            string temp = Path.Combine(Path.GetDirectoryName(path), ".ink-" + Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    file.Write(data, 0, data.Length);
                    file.Flush(true);
                }
                if (exists)
                {
                    if (!File.Exists(path) || Stamp(Bytes(path)) != stamp) throw new ConflictException();
                    File.Replace(temp, path, null);
                }
                else
                {
                    if (File.Exists(path)) throw new ConflictException();
                    File.Move(temp, path);
                }
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
            return result;
        }

        static bool Visible(FileSystemInfo item)
        {
            return !item.Name.StartsWith(".", StringComparison.Ordinal) &&
                (item.Attributes & (FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReparsePoint)) == 0 &&
                (item is DirectoryInfo || TextExtensions.Contains(item.Extension));
        }

        public static object[] Tree(string folder)
        {
            return new DirectoryInfo(folder).EnumerateFileSystemInfos().Where(Visible)
                .OrderByDescending(f => f is DirectoryInfo).ThenBy(f => f.Name, StringComparer.CurrentCultureIgnoreCase)
                .Select(f => (object)new { name = f.Name, path = f.FullName, folder = f is DirectoryInfo }).ToArray();
        }

        public static object[] Search(string folder, string query)
        {
            var hits = new List<object>();
            if (String.IsNullOrWhiteSpace(query)) return hits.ToArray();
            var pending = new Stack<DirectoryInfo>();
            pending.Push(new DirectoryInfo(folder));
            long remaining = 128L * 1024 * 1024;
            int entries = 30000;
            while (pending.Count > 0 && entries > 0 && remaining > 0 && hits.Count < 300)
            {
                DirectoryInfo current = pending.Pop();
                try
                {
                    if ((current.Attributes & FileAttributes.ReparsePoint) != 0) continue;
                    foreach (var item in current.EnumerateFileSystemInfos())
                    {
                        if (--entries <= 0 || remaining <= 0 || hits.Count >= 300) break;
                        if (!Visible(item)) continue;
                        if (item is DirectoryInfo) { pending.Push((DirectoryInfo)item); continue; }
                        try
                        {
                            long length = ((FileInfo)item).Length;
                            if (length > 4 * 1024 * 1024 || length > remaining) continue;
                            remaining -= length;
                            using (var reader = new StringReader(Read(item.FullName).text))
                            {
                                int line = 0;
                                string value;
                                while (hits.Count < 300 && (value = reader.ReadLine()) != null)
                                {
                                    line++;
                                    int index = value.IndexOf(query, StringComparison.OrdinalIgnoreCase);
                                    if (index < 0) continue;
                                    int start = Math.Max(0, index - 40);
                                    int end = Math.Min(value.Length, start + 180);
                                    if (start > 0 && Char.IsLowSurrogate(value[start])) start--;
                                    if (end < value.Length && Char.IsLowSurrogate(value[end])) end++;
                                    string snippet = value.Substring(start, end - start).Trim();
                                    hits.Add(new { path = item.FullName, name = item.Name, line = line, snippet = snippet });
                                }
                            }
                        }
                        catch (InvalidDataException) { }
                        catch (IOException) { }
                        catch (UnauthorizedAccessException) { }
                    }
                }
                catch (UnauthorizedAccessException) { }
                catch (IOException) { }
            }
            return hits.ToArray();
        }

        public static string SaveImage(string documentPath, byte[] png)
        {
            if (String.IsNullOrWhiteSpace(documentPath)) throw new IOException("请先保存文档，再粘贴图片。");
            if (png == null || !png.Take(8).SequenceEqual(new byte[] {137, 80, 78, 71, 13, 10, 26, 10}))
                throw new InvalidDataException("粘贴的图片不是 PNG 格式。");
            string folder = Path.GetFileNameWithoutExtension(documentPath) + ".assets";
            string dir = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(documentPath)), folder);
            Directory.CreateDirectory(dir);
            if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0) throw new IOException("无法向链接目录写入图片。");
            string name = "image-" + DateTime.Now.ToString("yyyyMMddHHmmssfff") + "-" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".png";
            string path = Path.Combine(dir, name);
            using (var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                stream.Write(png, 0, png.Length);
            return folder + "/" + name;
        }

        static string LocalImage(string documentPath, string url)
        {
            string path = url.Replace('/', '\\');
            if (path.StartsWith(@"\\", StringComparison.Ordinal)) return null;
            if (!Path.IsPathRooted(path))
            {
                if (String.IsNullOrWhiteSpace(documentPath)) return null;
                path = Path.Combine(Path.GetDirectoryName(documentPath), path);
            }
            path = Path.GetFullPath(path);
            if (path.StartsWith(@"\\", StringComparison.Ordinal) || path.IndexOf(':', 2) >= 0 ||
                !ImageExtensions.Contains(Path.GetExtension(path))) return null;
            string root = Path.GetPathRoot(path);
            DriveType type = new DriveInfo(root).DriveType;
            if (type != DriveType.Fixed && type != DriveType.Removable && type != DriveType.Ram) return null;
            string component = root;
            foreach (string name in path.Substring(root.Length).Split('\\'))
            {
                component = Path.Combine(component, name);
                if ((File.GetAttributes(component) & FileAttributes.ReparsePoint) != 0) return null;
            }
            return File.Exists(path) ? path : null;
        }

        public static string ResolveImage(string documentPath, string url)
        {
            if (String.IsNullOrWhiteSpace(url)) return null;
            try
            {
                url = url.Trim();
                if (url.StartsWith("<") && url.EndsWith(">")) url = url.Substring(1, url.Length - 2);
                if (url.StartsWith("file:", StringComparison.OrdinalIgnoreCase))
                {
                    Uri uri;
                    if (!Uri.TryCreate(url, UriKind.Absolute, out uri) || !uri.IsFile || uri.IsUnc || !String.IsNullOrEmpty(uri.Host)) return null;
                    return LocalImage(documentPath, uri.LocalPath);
                }
                if (url.IndexOf(':') >= 0 && (url.Length < 3 || url[1] != ':' || (url[2] != '\\' && url[2] != '/'))) return null;
                // Picker paths are native Windows names: a literal "%20" can be part of the filename.
                if (url.Contains("%") && Path.IsPathRooted(url))
                {
                    try
                    {
                        string literal = LocalImage(documentPath, url);
                        if (literal != null) return literal;
                    }
                    catch (FileNotFoundException) { }
                    catch (DirectoryNotFoundException) { }
                }
                return LocalImage(documentPath, Uri.UnescapeDataString(url));
            }
            catch (ArgumentException) { }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (NotSupportedException) { }
            catch (UriFormatException) { }
            return null;
        }
    }
}
