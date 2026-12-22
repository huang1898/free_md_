using System;
using System.IO;
using System.Linq;
using System.Text;
using Inkstone;

internal static class DiskTests
{
    static int count;
    static void Check(bool ok, string label)
    {
        if (!ok) throw new Exception(label);
        count++;
    }
    static void Throws<T>(Action action, string label) where T : Exception
    {
        try { action(); }
        catch (T) { count++; return; }
        throw new Exception(label);
    }
    static object Field(object row, string name) { return row.GetType().GetProperty(name).GetValue(row, null); }

    static void EncodingTests(string path)
    {
        var encodings = new Encoding[] {
            new UTF8Encoding(false), new UTF8Encoding(true),
            new UnicodeEncoding(false, true), new UnicodeEncoding(true, true),
            new UTF32Encoding(false, true), new UTF32Encoding(true, true), Encoding.GetEncoding(54936)
        };
        foreach (var encoding in encodings)
        {
            foreach (var eol in new[] {"\r\n", "\n", "\r"})
            {
                string original = "行一" + eol + "行二" + eol;
                File.WriteAllText(path, original, encoding);
                var doc = Disk.Read(path);
                Check(doc.text == "行一\n行二\n", "Normalize " + doc.encoding);
                Check(doc.eol == (eol == "\r\n" ? "CRLF" : eol == "\n" ? "LF" : "CR"), "Line ending");
                var saved = Disk.Save(path, "行三\n行二\n", doc.stamp, false);
                byte[] expected = encoding.GetPreamble().Concat(encoding.GetBytes(original.Replace("行一", "行三"))).ToArray();
                Check(File.ReadAllBytes(path).SequenceEqual(expected), "Preserve original format " + doc.encoding);
                Check(saved.stamp != doc.stamp && saved.stamp == Disk.Read(path).stamp, "Fresh stamp");
            }
        }
        File.WriteAllText(path, "A\r\nB\nC\rD", new UTF8Encoding(false));
        var mixed = Disk.Read(path);
        Disk.Save(path, mixed.text.Replace("C", "变动"), mixed.stamp, false);
        Check(File.ReadAllText(path) == "A\r\nB\n变动\rD", "Mixed line endings");
        File.WriteAllText(path, "a\rb\nc", new UTF8Encoding(false));
        var adjacent = Disk.Read(path);
        Disk.Save(path, "a\n\nc", adjacent.stamp, false);
        Check(Disk.Read(path).text == "a\n\nc", "Clearing the middle line must not collapse CR and LF");
        var binary = new byte[] {0, 5, 4, 0};
        File.WriteAllBytes(path, binary);
        Throws<InvalidDataException>(() => Disk.Read(path), "Refuse binary content");
        Throws<InvalidDataException>(() => Disk.Save(path, "替换", null, true), "Refuse unsupported content on save");
        Check(File.ReadAllBytes(path).SequenceEqual(binary), "Binary unchanged");
        File.WriteAllBytes(path, new byte[] { 0xef, 0xbb, 0xbf, 0xff });
        Throws<InvalidDataException>(() => Disk.Read(path), "Reject malformed BOM");
        File.Delete(path);
    }

    static void ConflictTests(string path)
    {
        var first = Disk.Save(path, "甲\n乙", "", false);
        Check(first.encoding == "UTF-8" && first.eol == "CRLF", "New UTF-8 file");
        File.WriteAllText(path, "同名外部修改");
        Throws<ConflictException>(() => Disk.Save(path, "覆盖", first.stamp, false), "Detect external writes");
        Check(File.ReadAllText(path) == "同名外部修改", "Unchanged after conflict");
        var second = Disk.Save(path, "强制", first.stamp, true);
        Check(File.ReadAllText(path) == "强制", "Force overwrite");
        Throws<InvalidDataException>(() => Disk.Save(path, "\ud800", second.stamp, false), "Unpaired surrogate");
        Check(File.ReadAllText(path) == "强制", "Preserve original on encoding failure");
        using (var reader = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            Throws<IOException>(() => Disk.Save(path, "锁定", second.stamp, false), "Sharing violation");
        Check(File.ReadAllText(path) == "强制", "Preserve original after failed replace");
        Check(Directory.GetFiles(Path.GetDirectoryName(path), ".ink-*.tmp").Length == 0, "Clean temp files");
        File.Delete(path);
        Throws<ConflictException>(() => Disk.Save(path, "覆盖", second.stamp, false), "Detect external deletion");
        Check(!File.Exists(path), "Deletion preserved");
        Disk.Save(path, "重新创建", second.stamp, true);
        Check(File.ReadAllText(path) == "重新创建", "Force recreate");
    }

    static void SearchTests(string root)
    {
        string sub = Directory.CreateDirectory(Path.Combine(root, "子目录")).FullName;
        File.WriteAllText(Path.Combine(sub, "稿件.MARKDOWN"), "第一行\nFoo内容\n数据");
        File.WriteAllText(Path.Combine(root, ".隐藏.md"), "Foo");
        File.WriteAllText(Path.Combine(root, "忽略.exe"), "Foo");
        File.WriteAllText(Path.Combine(root, "测试.txt"), "Foo");
        File.WriteAllBytes(Path.Combine(root, "二进制.md"), new byte[] {0, 0, 1});
        var tree = Disk.Tree(root);
        Check(tree.Length == 4 && (bool)Field(tree[0], "folder") && (string)Field(tree[0], "name") == "子目录", "Folder tree");
        var hits = Disk.Search(root, "fOO");
        Check(hits.Length == 2, "Search scope");
        var row = hits.Single(r => (string)Field(r, "name") == "稿件.MARKDOWN");
        Check((int)Field(row, "line") == 2 && (string)Field(row, "snippet") == "Foo内容", "Search line and snippet");
        File.WriteAllLines(Path.Combine(sub, "大量.md"), Enumerable.Repeat("关键字", 450));
        Check(Disk.Search(root, "关键字").Length == 300, "Search result cap");
        Check(Disk.Search(root, "").Length == 0, "No empty queries");
        string split = "🔬" + new string('a',39) + "needle" + new string('b',134) + "🎵";
        File.WriteAllText(Path.Combine(root,"表情.md"), split);
        string snippet = (string)Field(Disk.Search(root,"needle").Single(), "snippet");
        Check(!Char.IsLowSurrogate(snippet.First()) && !Char.IsHighSurrogate(snippet.Last()), "No split Unicode characters in search results");
    }

    static void ImageTests(string path)
    {
        byte[] png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=");
        var relative = Disk.SaveImage(path, png);
        Check(relative.StartsWith("文 档.assets/") && relative != Disk.SaveImage(path, png), "Unique relative names");
        string full = Path.Combine(Path.GetDirectoryName(path), relative.Replace('/', '\\'));
        Check(Disk.ResolveImage(path, relative) == full && File.ReadAllBytes(full).SequenceEqual(png), "Relative image");
        Check(Disk.ResolveImage(path, relative.Replace(" ", "%20")) == full, "URL spaces");
        Check(Disk.ResolveImage(path, new Uri(full).AbsoluteUri) == full, "File URI");
        Check(Disk.ResolveImage(null, full) == full, "Absolute local image");
        string literal = Path.Combine(Path.GetDirectoryName(full), "封面%20图片.png");
        File.WriteAllBytes(Path.Combine(Path.GetDirectoryName(full), "封面 图片.png"),png);
        File.WriteAllBytes(literal,png);
        Check(Disk.ResolveImage(null, literal) == literal, "Exact Windows path containing percent digits");
        foreach (string blocked in new[] { path, @"\\server\share\pic.png", "file://host/image.png", "https://host/a.png", "data:text/html,hi", "unknown.png", "C:/no.md:abc.png" })
            Check(Disk.ResolveImage(path, blocked) == null, "Block " + blocked);
        Throws<InvalidDataException>(() => Disk.SaveImage(path, new byte[] { 0 }), "Reject non-PNG");
        Throws<IOException>(() => Disk.SaveImage("", png), "Require document path");
    }

    static int Main()
    {
        string root = Path.Combine(Path.GetTempPath(), "Inkstone-Disk-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            string path = Path.Combine(root, "文 档.md");
            EncodingTests(path);
            ConflictTests(path);
            SearchTests(root);
            ImageTests(path);
            Console.WriteLine("Disk: {0} checks passed.", count);
            return 0;
        }
        catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
        finally { Directory.Delete(root, true); }
    }
}
