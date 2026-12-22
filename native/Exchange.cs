using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace Inkstone
{
    internal sealed class Exchange
    {
        const int MB = 1024 * 1024;
        const string Rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
        static readonly XNamespace W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
        static readonly XNamespace R = Rel.TrimEnd('/');
        static readonly XNamespace A = "http://schemas.openxmlformats.org/drawingml/2006/main";
        static readonly XNamespace Pic = "http://schemas.openxmlformats.org/drawingml/2006/picture";
        static readonly XNamespace WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
        static readonly XNamespace Pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
        static readonly XNamespace H = "http://www.w3.org/1999/xhtml";
        // Markdown escapes only ASCII punctuation. Treat code and native Windows paths as literals.
        const string Escaped = @"\\([!-/:-@\[-\x60{-~])";
        static readonly Regex Escapes = new Regex(Escaped);
        static readonly Regex Inlines = new Regex(
            @"(?<path>(?:(?<![a-zA-Z0-9_])[a-zA-Z]:\\|\\\\(?=[^\s\\]+\\))\S+)" +
            @"|(?<escape>" + Escaped + @")|(?<mark>\x60+)(?<body>.+?)\k<mark>(?!\x60)" +
            @"|(?<mark>\*\*|~~|==|\*)(?<body>(?:\\.|[^\\])+?)\k<mark>" +
            @"|(?<![a-zA-Z0-9_])(?<mark>__?)(?<body>(?:\\.|[^\\])+?)\k<mark>(?![a-zA-Z0-9_])" +
            @"|(?<image>!?)\[(?<label>(?:\\.|[^\]\\])*)\]\((?<url><[^>]+>|(?:[^()]|\([^()]*\))+)\)",
            RegexOptions.None, TimeSpan.FromSeconds(2));
        readonly List<Block> blocks = new List<Block>();
        readonly List<Picture> pictures = new List<Picture>();
        readonly string source;
        int mediaBytes;

        sealed class Picture
        {
            public int id, width, height;
            public string alt, file, mime;
            public byte[] data;
        }

        sealed class Span
        {
            public string type, text, link;
            public Picture image;
        }

        sealed class Block
        {
            public string kind, text, marker;
            public int level;
            public List<Span> parts;
            public List<List<Span>[]> rows;
        }

        Picture GetPicture(string url, string alt)
        {
            byte[] data;
            if (url.StartsWith("data:image/png;base64,") || url.StartsWith("data:image/jpeg;base64,"))
            {
                if (url.Length > 23 * MB) return null;
                try { data = Convert.FromBase64String(url.Substring(url.IndexOf(',') + 1)); }
                catch (FormatException) { return null; }
            }
            else
            {
                string path = Disk.ResolveImage(source, url);
                if (path == null || new FileInfo(path).Length > 16 * MB) return null;
                data = File.ReadAllBytes(path);
            }
            string mime = ImageType(data);
            if (mime == null) return null;
            if (pictures.Count >= 512 || mediaBytes + data.Length > 64 * MB)
                throw new InvalidDataException("导出图片总量过大，请减少图片后重试。");
            int id = pictures.Count + 1;
            var p = new Picture { id = id, alt = alt, mime = mime, data = data,
                file = "media/image" + id + (mime == "image/png" ? ".png" : ".jpg") };
            try
            {
                using (var stream = new MemoryStream(data, false))
                using (var im = Image.FromStream(stream, false, false))
                {
                    double scale = Math.Min(1, Math.Min(580.0 / im.Width, 820.0 / im.Height));
                    p.width = Math.Max(1, (int)(im.Width * scale));
                    p.height = Math.Max(1, (int)(im.Height * scale));
                }
            }
            catch (ArgumentException) { return null; }
            mediaBytes += data.Length;
            pictures.Add(p);
            return p;
        }

        static string ImageType(byte[] data)
        {
            if (data.Length > 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff) return "image/jpeg";
            return data.Take(8).SequenceEqual(new byte[] {137,80,78,71,13,10,26,10}) ? "image/png" : null;
        }

        static bool WebLink(string value)
        {
            Uri uri;
            return Uri.TryCreate(value, UriKind.Absolute, out uri) &&
                (uri.Scheme == "https" || uri.Scheme == "http" || uri.Scheme == "mailto");
        }

        List<Span> ParseLine(string text)
        {
            var spans = new List<Span>();
            int end = 0;
            foreach (Match m in Inlines.Matches(text))
            {
                // Consume escaped delimiters before matching formatting, then unescape the whole text run once.
                if (m.Groups["escape"].Success) continue;
                if (m.Index != end) spans.Add(new Span {text = Escapes.Replace(text.Substring(end, m.Index - end), "$1")});
                string marker = m.Groups["mark"].Value, content = m.Groups["body"].Value;
                var span = new Span { type = marker };
                if (m.Groups["path"].Success) span.text = m.Value;
                else if (marker.StartsWith("`")) { span.type = "`"; span.text = content; }
                else if (m.Groups["url"].Success)
                {
                    span.text = Escapes.Replace(m.Groups["label"].Value, "$1");
                    string url = m.Groups["url"].Value.Trim('<','>');
                    if (m.Groups["image"].Value == "!")
                    {
                        span.image = GetPicture(url, span.text);
                        if (span.image == null) span.text = "[图片：" + span.text + "]";
                    }
                    else if (WebLink(url)) span.link = url;
                }
                else span.text = Escapes.Replace(content, "$1");
                spans.Add(span);
                end = m.Index + m.Length;
            }
            if (end < text.Length) spans.Add(new Span {text = Escapes.Replace(text.Substring(end), "$1")});
            return spans;
        }

        static string[] Cells(string line)
        {
            line = line.Trim();
            int start = line.StartsWith("|") ? 1 : 0;
            var cells = new List<string>();
            for (int i = start; i < line.Length; i++)
            {
                if (line[i] == '\\') { i++; continue; }
                if (line[i] == '`')
                {
                    int j = i+1;
                    while (j < line.Length && line[j]=='`') j++;
                    int close = line.IndexOf(line.Substring(i,j-i), j, StringComparison.Ordinal);
                    i = close < 0 ? j-1 : close+(j-i)-1;
                    continue;
                }
                if (line[i] != '|') continue;
                cells.Add(line.Substring(start,i-start).Trim());
                if (cells.Count > 64) throw new InvalidDataException("表格列数过多。");
                start = i+1;
            }
            if (start < line.Length || cells.Count == 0) cells.Add(line.Substring(start).Trim());
            if (cells.Count > 64) throw new InvalidDataException("表格列数过多。");
            return cells.ToArray();
        }

        Exchange(string markdown, string documentPath)
        {
            source = documentPath;
            var lines = markdown.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            for (int i = 0; i < lines.Length; i++)
            {
                string line = lines[i];
                if (String.IsNullOrWhiteSpace(line)) continue;
                if (blocks.Count >= 100000) throw new InvalidDataException("文档段落过多，请分开导出。");
                var b = new Block {kind = "p", text = line};
                blocks.Add(b);
                Match fence = Regex.Match(line, @"^ {0,3}(`{3,}|~{3,})");
                if (fence.Success)
                {
                    string token = fence.Groups[1].Value;
                    int first = ++i;
                    for (; i < lines.Length; i++)
                    {
                        string closing = lines[i].Trim();
                        if (closing.Length >= token.Length && closing.All(ch => ch == token[0])) break;
                    }
                    b.kind = "code";
                    b.text = String.Join("\n", lines, first, i - first);
                    b.parts = new List<Span> {new Span {type = "`", text = b.text}};
                    continue;
                }
                if (line.Contains("|") && i + 1 < lines.Length && lines[i+1].Contains("|") &&
                    Cells(lines[i+1]).All(c => Regex.IsMatch(c, @"^:?-+:?$")))
                {
                    b.kind = "table";
                    b.rows = new List<List<Span>[]> {Cells(line).Select(ParseLine).ToArray()};
                    i++;
                    while (i + 1 < lines.Length && lines[i+1].Contains("|"))
                        b.rows.Add(Cells(lines[++i]).Select(ParseLine).ToArray());
                    continue;
                }
                Match match = Regex.Match(line, @"^\s*(#{1,6}|[-*+]|\d+[.)]|>)\s+(.*)$");
                if (match.Success)
                {
                    b.marker = match.Groups[1].Value;
                    b.text = match.Groups[2].Value;
                    if (b.marker[0] == '#') { b.kind = "h"; b.level = b.marker.Length; }
                    else if (b.marker == ">") b.kind = "quote";
                    else b.kind = Char.IsDigit(b.marker[0]) ? "ol" : "ul";
                }
                b.parts = ParseLine(b.text);
            }
        }

        public static void Export(string kind, string path, string markdown, string documentPath, string title = null)
        {
            if (kind != "docx" && kind != "epub" && kind != "rtf") throw new ArgumentException("不支持的导出格式。");
            path = Path.GetFullPath(path);
            if (!String.IsNullOrWhiteSpace(documentPath) && String.Equals(path, Path.GetFullPath(documentPath), StringComparison.OrdinalIgnoreCase))
                throw new IOException("请勿将导出文件覆盖到源文档。");
            var exchange = new Exchange(markdown, documentPath);
            string tmp = Path.Combine(Path.GetDirectoryName(path), ".ink-export-" + Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                using (var file = new FileStream(tmp, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None))
                {
                    if (kind == "rtf") exchange.Rtf(file);
                    else if (kind == "docx") exchange.Docx(file);
                    else exchange.Epub(file, title ?? Path.GetFileNameWithoutExtension(path));
                }
                if (File.Exists(path)) File.Replace(tmp, path, null);
                else File.Move(tmp, path);
            }
            finally { if (File.Exists(tmp)) File.Delete(tmp); }
        }

        static XAttribute Attr(XName name, object value) { return new XAttribute(name, value); }
        static XElement E(XName name, params object[] nodes) { return new XElement(name, nodes); }
        static XElement Val(string tag, object value) { return E(W + tag, Attr(W + "val", value)); }
        static void AddXml(ZipArchive z, string name, XElement root)
        {
            using (var stream = z.CreateEntry(name).Open()) root.Save(stream, SaveOptions.DisableFormatting);
        }
        void AddMedia(ZipArchive z, string prefix)
        {
            foreach (var p in pictures)
                using (var stream = z.CreateEntry(prefix + p.file).Open()) stream.Write(p.data, 0, p.data.Length);
        }

        static XElement Relationship(string id, string type, string target)
        {
            return E(Pkg+"Relationship", Attr("Id",id), Attr("Type",Rel+type), Attr("Target",target));
        }
        static XElement WordImage(Picture p)
        {
            int x = p.width * 9525, y = p.height * 9525;
            var image = E(Pic+"pic",
                E(Pic+"nvPicPr", E(Pic+"cNvPr", Attr("id",p.id), Attr("name",p.file)), E(Pic+"cNvPicPr")),
                E(Pic+"blipFill", E(A+"blip",Attr(R+"embed","image"+p.id)), E(A+"stretch",E(A+"fillRect"))),
                E(Pic+"spPr", E(A+"xfrm", E(A+"off",Attr("x",0),Attr("y",0)), E(A+"ext",Attr("cx",x),Attr("cy",y))),
                    E(A+"prstGeom", Attr("prst","rect"), E(A+"avLst"))));
            return E(W+"drawing", E(WP+"inline", E(WP+"extent",Attr("cx",x),Attr("cy",y)),
                E(WP+"docPr", Attr("id",p.id), Attr("name",p.file), Attr("descr",p.alt)),
                E(A+"graphic", E(A+"graphicData", Attr("uri",Pic.NamespaceName),image))));
        }
        readonly XElement relationships = E(Pkg+"Relationships", Relationship("styles","styles","styles.xml"));
        int links;

        XElement WordRun(Span part)
        {
            if (part.image != null) return E(W+"r",WordImage(part.image));
            var style = E(W+"rPr");
            if (part.type == "**" || part.type == "__") style.Add(E(W+"b"));
            if (part.type == "*" || part.type == "_") style.Add(E(W+"i"));
            if (part.type == "~~") style.Add(E(W+"strike"));
            if (part.type == "==") style.Add(Val("highlight","yellow"));
            if (part.type == "\x60") style.Add(E(W+"rFonts", Attr(W+"ascii","Consolas"), Attr(W+"hAnsi","Consolas")));
            if (part.link != null) style.Add(Val("color","286DB4"),Val("u","single"));
            var run = E(W+"r",style);
            bool first = true;
            foreach (var line in part.text.Split('\n'))
            {
                if (!first) run.Add(E(W+"br"));
                first = false;
                run.Add(E(W+"t",Attr(XNamespace.Xml+"space","preserve"),line));
            }
            if (part.link == null) return run;
            string id = "link" + (++links);
            var link = Relationship(id,"hyperlink",part.link);
            link.Add(Attr("TargetMode","External"));
            relationships.Add(link);
            return E(W+"hyperlink",Attr(R+"id",id),run);
        }
        static string Prefix(Block b) { return b.kind == "ol" ? b.marker + " " : b.kind == "ul" ? "• " : ""; }

        XElement WordBlock(Block b)
        {
            if (b.kind == "table")
            {
                int n = b.rows.Max(row => row.Length);
                var border = E(W+"tblBorders", new[]{"top","left","bottom","right","insideH","insideV"}
                    .Select(side => E(W+side,Attr(W+"val","single"),Attr(W+"sz",4),Attr(W+"color","CAD0D8"))));
                var table = E(W+"tbl", E(W+"tblPr",E(W+"tblW",Attr(W+"w","5000"),Attr(W+"type","pct")),border),
                    E(W+"tblGrid", Enumerable.Range(0,n).Select(i => E(W+"gridCol",Attr(W+"w",9000/n)))));
                foreach (var row in b.rows)
                {
                    var tr = E(W+"tr");
                    for (int i = 0; i < n; i++)
                    {
                        var props = E(W+"tcPr",E(W+"tcW",Attr(W+"w",9000/n),Attr(W+"type","dxa")));
                        if (row == b.rows[0]) props.Add(E(W+"shd",Attr(W+"fill","E9EFF5")));
                        tr.Add(E(W+"tc",props,E(W+"p", i < row.Length ? row[i].Select(WordRun) : null)));
                    }
                    table.Add(tr);
                }
                return table;
            }
            var pr = E(W+"pPr");
            if (b.kind == "h") pr.Add(Val("pStyle","Heading" + b.level));
            if (b.kind == "quote") pr.Add(Val("pStyle","Quote"),E(W+"ind",Attr(W+"left",420)));
            if (b.kind == "code") pr.Add(Val("pStyle","Code"),E(W+"shd",Attr(W+"fill","F3F5F7")));
            if (Prefix(b) != "") pr.Add(E(W+"ind",Attr(W+"left",480),Attr(W+"hanging",300)));
            return E(W+"p",pr, Prefix(b) == "" ? null : WordRun(new Span{text=Prefix(b)}), b.parts.Select(WordRun));
        }
        static XElement WordStyle(string name, int level)
        {
            var style = E(W+"style",Attr(W+"type","paragraph"), Attr(W+"styleId",name),
                Val("name",level == 0 ? name : "heading " + level));
            if (name != "Normal") style.Add(Val("basedOn","Normal"));
            if (level > 0) style.Add(E(W+"pPr",E(W+"keepNext"),Val("outlineLvl",level-1)),
                E(W+"rPr",E(W+"b"),Val("sz",new[]{0,36,32,28,26,24,22}[level])));
            return style;
        }

        void Docx(Stream output)
        {
            XNamespace ct = "http://schemas.openxmlformats.org/package/2006/content-types";
            const string docType = "application/vnd.openxmlformats-officedocument.wordprocessingml.";
            using (var zip = new ZipArchive(output,ZipArchiveMode.Create,true))
            {
                AddXml(zip,"[Content_Types].xml",E(ct+"Types",
                    E(ct+"Default",Attr("Extension","rels"),Attr("ContentType","application/vnd.openxmlformats-package.relationships+xml")),
                    E(ct+"Default",Attr("Extension","xml"),Attr("ContentType","application/xml")),
                    E(ct+"Default",Attr("Extension","png"),Attr("ContentType","image/png")),
                    E(ct+"Default",Attr("Extension","jpg"),Attr("ContentType","image/jpeg")),
                    E(ct+"Override",Attr("PartName","/word/document.xml"),Attr("ContentType",docType+"document.main+xml")),
                    E(ct+"Override",Attr("PartName","/word/styles.xml"),Attr("ContentType",docType+"styles+xml"))));
                AddXml(zip,"_rels/.rels",E(Pkg+"Relationships",Relationship("document","officeDocument","word/document.xml")));
                var normal = WordStyle("Normal",0);
                normal.SetAttributeValue(W+"default",1);
                normal.Add(E(W+"pPr", E(W+"spacing", Attr(W+"after",135), Attr(W+"line",340),Attr(W+"lineRule","auto"))),
                    E(W+"rPr",E(W+"rFonts",Attr(W+"ascii","Calibri"),Attr(W+"eastAsia","微软雅黑")),Val("sz",22)));
                AddXml(zip,"word/styles.xml",E(W+"styles",Attr(XNamespace.Xmlns+"w",W),normal,WordStyle("Quote",0),
                    WordStyle("Code",0),Enumerable.Range(1,6).Select(i=>WordStyle("Heading"+i,i))));
                var body = E(W+"body",blocks.Select(WordBlock));
                if (!body.HasElements || body.Elements().Last().Name == W+"tbl") body.Add(E(W+"p"));
                body.Add(E(W+"sectPr",E(W+"pgSz",Attr(W+"w",11906),Attr(W+"h",16838)),
                    E(W+"pgMar",Attr(W+"top",1440),Attr(W+"right",1440),Attr(W+"bottom",1440),Attr(W+"left",1440),
                        Attr(W+"header",720),Attr(W+"footer",720),Attr(W+"gutter",0))));
                AddXml(zip,"word/document.xml",E(W+"document",Attr(XNamespace.Xmlns+"w",W),Attr(XNamespace.Xmlns+"r",R),
                    Attr(XNamespace.Xmlns+"wp",WP),Attr(XNamespace.Xmlns+"a",A),Attr(XNamespace.Xmlns+"pic",Pic),body));
                foreach (var p in pictures) relationships.Add(Relationship("image"+p.id,"image",p.file));
                AddXml(zip,"word/_rels/document.xml.rels",relationships);
                AddMedia(zip,"word/");
            }
        }

        static object HtmlSpan(Span part)
        {
            if (part.image != null) return E(H+"img",Attr("src",part.image.file),Attr("alt",part.text));
            if (part.link != null) return E(H+"a",Attr("href",part.link),part.text);
            string tag = part.type == "**" || part.type == "__" ? "strong" : part.type == "*" || part.type == "_" ? "em" :
                part.type == "\x60" ? "code" : part.type == "~~" ? "del" : part.type == "==" ? "mark" : null;
            if (tag == null) return part.text;
            return E(H+tag,part.text);
        }

        void Epub(Stream output, string title)
        {
            // .NET Framework deflates even NoCompression entries. Start with an empty EPUB ZIP
            // containing only a stored "mimetype" entry (application/epub+zip), then append files.
            byte[] seed = Convert.FromBase64String("UEsDBBQAAAAAAAAAIQBvYassFAAAABQAAAAIAAAAbWltZXR5cGVhcHBsaWNhdGlvbi9lcHViK3ppcFBLAQIUABQAAAAAAAAAIQBvYassFAAAABQAAAAIAAAAAAAAAAAAAACAAQAAAABtaW1ldHlwZVBLBQYAAAAAAQABADYAAAA6AAAAAAA=");
            output.Write(seed,0,seed.Length);
            output.Position = 0;
            XNamespace container = "urn:oasis:names:tc:opendocument:xmlns:container";
            XNamespace opf = "http://www.idpf.org/2007/opf", dc = "http://purl.org/dc/elements/1.1/";
            XNamespace epub = "http://www.idpf.org/2007/ops";
            using (var zip = new ZipArchive(output,ZipArchiveMode.Update,true))
            {
                AddXml(zip,"META-INF/container.xml",E(container+"container",Attr("version","1.0"),
                    E(container+"rootfiles",E(container+"rootfile",Attr("full-path","EPUB/package.opf"),Attr("media-type","application/oebps-package+xml")))));
                var manifest = E(opf+"manifest",
                    E(opf+"item",Attr("id","doc"),Attr("href","text.xhtml"),Attr("media-type","application/xhtml+xml")),
                    E(opf+"item",Attr("id","nav"),Attr("href","nav.xhtml"),Attr("media-type","application/xhtml+xml"),Attr("properties","nav")),
                    pictures.Select(p=>E(opf+"item",Attr("id","img"+p.id),Attr("href",p.file),Attr("media-type",p.mime))));
                AddXml(zip,"EPUB/package.opf",E(opf+"package",Attr("version","3.0"),Attr("unique-identifier","book"),
                    E(opf+"metadata",Attr(XNamespace.Xmlns+"dc",dc),E(dc+"identifier",Attr("id","book"),"urn:uuid:"+Guid.NewGuid()),
                        E(dc+"title",title),E(dc+"language","zh-CN"),E(opf+"meta",Attr("property","dcterms:modified"),
                        DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ",CultureInfo.InvariantCulture))),
                    manifest,E(opf+"spine",E(opf+"itemref",Attr("idref","doc")))));
                var body = E(H+"body");
                var contents = E(H+"ol");
                int index = 0;
                XElement list = null;
                foreach (var b in blocks)
                {
                    if (b.kind == "ul" || b.kind == "ol")
                    {
                        if (list == null || list.Name != H+b.kind) { list = E(H+b.kind); body.Add(list); }
                        list.Add(E(H+"li",b.parts.Select(HtmlSpan)));
                        continue;
                    }
                    list = null;
                    if (b.kind == "table")
                        body.Add(E(H+"table", E(H+"tbody",b.rows.Select((row,i)=>E(H+"tr",
                            row.Select(cell=>E(H+(i==0?"th":"td"),cell.Select(HtmlSpan))))))));
                    else if (b.kind == "h")
                    {
                        string id = "h"+(++index);
                        body.Add(E(H+("h"+b.level),Attr("id",id),b.parts.Select(HtmlSpan)));
                        contents.Add(E(H+"li",E(H+"a",Attr("href","text.xhtml#"+id),String.Concat(b.parts.Select(s=>s.text)))));
                    }
                    else body.Add(E(H+(b.kind=="quote"?"blockquote":b.kind=="code"?"pre":"p"), b.parts.Select(HtmlSpan)));
                }
                if (index == 0) contents.Add(E(H+"li",E(H+"a",Attr("href","text.xhtml"),title)));
                AddXml(zip,"EPUB/text.xhtml",E(H+"html",Attr(XNamespace.Xml+"lang","zh-CN"),
                    E(H+"head",E(H+"title",title),E(H+"style","body{line-height:1.6}img{max-width:100%;height:auto}table{border-collapse:collapse}td,th{padding:.4em;border:1px solid #bbb}pre{white-space:pre-wrap}")),body));
                AddXml(zip,"EPUB/nav.xhtml",E(H+"html",Attr(XNamespace.Xmlns+"epub",epub),Attr(XNamespace.Xml+"lang","zh-CN"),
                    E(H+"head",E(H+"title","目录")),E(H+"body",E(H+"nav",Attr(epub+"type","toc"),E(H+"h1","目录"),contents))));
                AddMedia(zip,"EPUB/");
            }
        }

        static void RtfText(TextWriter writer, string text)
        {
            foreach (char ch in text)
            {
                if (ch == '\n') writer.Write(@"\line ");
                else if (ch == '\t') writer.Write(@"\tab ");
                else if (ch > 126) writer.Write(@"\u" + ((short)ch).ToString(CultureInfo.InvariantCulture) + "?");
                else { if (ch == '{' || ch == '}' || ch == '\\') writer.Write('\\'); writer.Write(ch); }
            }
        }
        static void RtfParts(TextWriter writer, List<Span> parts)
        {
            foreach (var part in parts)
            {
                writer.Write("{");
                if (part.image != null)
                {
                    var p = part.image;
                    writer.Write(p.mime == "image/png" ? @"\pict\pngblip" : @"\pict\jpegblip");
                    writer.Write(@"\picwgoal" + p.width*15 + @"\pichgoal" + p.height*15 + " ");
                    for (int i=0; i<p.data.Length; i+=4096)
                        writer.WriteLine(BitConverter.ToString(p.data,i,Math.Min(4096,p.data.Length-i)).Replace("-",""));
                }
                else
                {
                    if (part.type == "**" || part.type == "__") writer.Write(@"\b ");
                    if (part.type == "*" || part.type == "_") writer.Write(@"\i ");
                    if (part.type == "~~") writer.Write(@"\strike ");
                    if (part.type == "==") writer.Write(@"\highlight1 ");
                    if (part.type == "\x60") writer.Write(@"\f1 ");
                    if (part.link != null) writer.Write(@"\ul ");
                    RtfText(writer, part.text);
                    if (part.link != null && part.link != part.text) RtfText(writer," ("+part.link+")");
                }
                writer.Write("}");
            }
        }

        static byte[] ReadPart(ZipArchiveEntry entry, int limit)
        {
            if (entry.Length > limit) throw new InvalidDataException("Word 文档中的内容过大。");
            using (var input = entry.Open())
            {
                var buffer = new byte[(int)entry.Length];
                for (int i = 0; i < buffer.Length; )
                {
                    int n = input.Read(buffer,i,buffer.Length-i);
                    if (n == 0) throw new InvalidDataException("Word 文档内容不完整。");
                    i += n;
                }
                if (input.ReadByte() != -1) throw new InvalidDataException("Word 文档的解压长度异常。");
                return buffer;
            }
        }
        static XElement PartXml(ZipArchive zip, string name, int limit)
        {
            var entry = zip.GetEntry(name);
            if (entry == null) return E("missing");
            var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit,
                XmlResolver = null, MaxCharactersInDocument = limit, IgnoreComments = true };
            using (var stream = new MemoryStream(ReadPart(entry, limit),false))
            using (var reader = XmlReader.Create(stream,settings)) return XElement.Load(reader);
        }

        sealed class WordReader
        {
            readonly ZipArchive zip;
            readonly Dictionary<string,string> images = new Dictionary<string,string>();
            readonly Dictionary<string,string> links = new Dictionary<string,string>();
            readonly Dictionary<string,string> styles = new Dictionary<string,string>();
            readonly Dictionary<string,string> lists = new Dictionary<string,string>();
            readonly Dictionary<string,int> counters = new Dictionary<string,int>();
            int totalImageBytes;
            public WordReader(ZipArchive archive)
            {
                zip = archive;
                foreach (var rel in PartXml(zip,"word/_rels/document.xml.rels",2*MB).Elements(Pkg+"Relationship"))
                {
                    string id = (string)rel.Attribute("Id"), target = (string)rel.Attribute("Target"), type = (string)rel.Attribute("Type");
                    if (String.IsNullOrEmpty(id) || String.IsNullOrEmpty(target)) continue;
                    if (type == Rel+"hyperlink" && WebLink(target)) links[id] = target;
                    if (type == Rel+"image" && (string)rel.Attribute("TargetMode")!="External" &&
                        Regex.IsMatch(target,@"^(?:/word/)?media/[^/:\\]+$"))
                        images[id] = target[0] == '/' ? target.TrimStart('/') : "word/" + target;
                }
                foreach (var style in PartXml(zip,"word/styles.xml",4*MB).Elements(W+"style"))
                {
                    string key = (string)style.Attribute(W+"styleId");
                    if (!String.IsNullOrEmpty(key)) styles[key] = Value(style.Element(W+"name"));
                }
                var numbering = PartXml(zip,"word/numbering.xml",4*MB);
                var formats = new Dictionary<string,string>();
                foreach (var def in numbering.Elements(W+"abstractNum"))
                    foreach (var level in def.Elements(W+"lvl"))
                        formats[(string)def.Attribute(W+"abstractNumId")+":"+(string)level.Attribute(W+"ilvl")] = Value(level.Element(W+"numFmt"));
                foreach (var num in numbering.Elements(W+"num"))
                {
                    string key = (string)num.Attribute(W+"numId");
                    for (int level = 0; level <= 8; level++)
                    {
                        string format;
                        if (formats.TryGetValue(Value(num.Element(W+"abstractNumId"))+":"+level,out format))
                            lists[key+":"+level] = format;
                    }
                }
            }
            static string Value(XElement e) { return e == null ? "" : (string)e.Attribute(W+"val") ?? ""; }
            static bool Enabled(XElement props, string key)
            {
                var e = props.Element(W+key);
                return e != null && Value(e)!="0" && Value(e)!="false" && Value(e)!="off";
            }
            string Image(XElement drawing)
            {
                var blip = drawing.Descendants(A+"blip").FirstOrDefault();
                string path;
                if (blip == null || !images.TryGetValue((string)blip.Attribute(R+"embed")??"",out path)) return "";
                var entry = zip.GetEntry(path);
                if (entry == null) return "";
                if (entry.Length > 16*MB || totalImageBytes+entry.Length > 20*MB)
                    throw new InvalidDataException("文档中的内嵌图片超过导入上限。");
                var data = ReadPart(entry,16*MB);
                totalImageBytes += data.Length;
                var type = ImageType(data);
                if (type == null) return "";
                var props = drawing.Descendants(WP+"docPr").FirstOrDefault();
                string alt = props == null ? "" : (string)props.Attribute("descr") ?? "";
                return "!["+alt.Replace("]","\\]")+"](data:"+type+";base64,"+Convert.ToBase64String(data)+")";
            }
            static string CodeFence(string value, int minimum)
            {
                int count = 0, length = minimum;
                foreach (char ch in value)
                {
                    count = ch == '`' ? count + 1 : 0;
                    if (count >= length) length = count + 1;
                }
                return new string('`',length);
            }
            string Run(XElement run, bool code, bool inTable)
            {
                var content = new StringBuilder();
                var pr = run.Element(W+"rPr") ?? E(W+"rPr");
                var fonts = pr.Element(W+"rFonts");
                bool mono = fonts != null && (string)fonts.Attribute(W+"ascii") == "Consolas";
                foreach (var n in run.Elements())
                {
                    if (n.Name==W+"t") content.Append(inTable && !mono && !code
                        ? Regex.Replace(n.Value, @"\\(?=[!-/:-@\[-\x60{-~]|$)", @"\\").Replace("|","\\|") : n.Value);
                    else if (n.Name==W+"tab") content.Append('\t');
                    else if (n.Name==W+"br" || n.Name==W+"cr") content.Append('\n');
                    else if (n.Name==W+"drawing") content.Append(Image(n));
                }
                string text = content.ToString();
                if (code || String.IsNullOrWhiteSpace(text)) return text;
                if (mono)
                {
                    string fence = CodeFence(text,1);
                    text = fence+text+fence;
                }
                if (Enabled(pr,"b")) text = "**"+text+"**";
                if (Enabled(pr,"i")) text = "*"+text+"*";
                if (Enabled(pr,"strike")) text = "~~"+text+"~~";
                if (Enabled(pr,"highlight")) text = "=="+text+"==";
                return text;
            }
            string Paragraph(XElement paragraph, bool inTable = false)
            {
                XElement pr = paragraph.Element(W+"pPr") ?? E(W+"pPr");
                string style = Value(pr.Element(W+"pStyle")), name;
                if (styles.TryGetValue(style,out name) && name.Length>0) style = name;
                bool code = style == "Code" || style == "代码";
                var text = new StringBuilder();
                foreach (var item in paragraph.Elements())
                {
                    if (item.Name==W+"r") text.Append(Run(item,code,inTable));
                    else if (item.Name==W+"hyperlink")
                    {
                        string label = String.Concat(item.Elements(W+"r").Select(r=>Run(r,code,inTable))), target;
                        text.Append(links.TryGetValue((string)item.Attribute(R+"id")??"",out target) ?
                            "["+label+"]("+target.Replace(")","%29")+")" : label);
                    }
                    else if (item.Name==W+"ins" || item.Name==W+"sdt" || item.Name==W+"smartTag")
                        foreach (var run in item.Descendants(W+"r")) text.Append(Run(run,code,inTable));
                }
                string value = text.ToString();
                if (code)
                {
                    string fence = CodeFence(value,3);
                    return fence+"\n"+value+"\n"+fence;
                }
                Match heading = Regex.Match(style,@"^(heading|标题)\s*([1-6])$",RegexOptions.IgnoreCase);
                if (heading.Success) return new string('#',heading.Groups[2].Value[0]-'0')+" "+value;
                if (style=="Title" || style=="标题") return "# "+value;
                if (style=="Quote" || style=="引用") return "> "+value;
                XElement num = pr.Element(W+"numPr");
                if (num != null && Value(num.Element(W+"numId"))!="0")
                {
                    int level;
                    Int32.TryParse(Value(num.Element(W+"ilvl")),out level);
                    level=Math.Max(0,Math.Min(8,level));
                    string key = Value(num.Element(W+"numId"))+":"+level, format;
                    int n;
                    counters.TryGetValue(key,out n);
                    counters[key] = ++n;
                    return new string(' ',level*2)+(lists.TryGetValue(key,out format)&&format=="bullet"?"- ":n+". ")+value;
                }
                return value.StartsWith("• ") ? "- " + value.Substring(2) : value;
            }
            static void Limit(StringBuilder sb)
            {
                if (sb.Length > 32*MB) throw new InvalidDataException("导入后 Markdown 文档超过 32 MB。");
            }
            public string Read()
            {
                var body = PartXml(zip,"word/document.xml",16*MB).Element(W+"body");
                if (body == null) throw new InvalidDataException("找不到 Word 正文，请选择普通 DOCX 文档。");
                var markdown = new StringBuilder();
                foreach (var item in body.Elements())
                {
                    if (item.Name == W+"p")
                    {
                        string value = Paragraph(item);
                        if (!String.IsNullOrWhiteSpace(value)) markdown.Append(value).Append("\n\n");
                    }
                    else if (item.Name == W+"tbl")
                    {
                        bool header = true;
                        foreach (var row in item.Elements(W+"tr"))
                        {
                            var cells = row.Elements(W+"tc").Select(cell=>String.Join("<br>",cell.Elements(W+"p").Select(p=>Paragraph(p,true)))
                                .Replace("\n","<br>")).ToArray();
                            markdown.Append("| ").Append(String.Join(" | ",cells)).Append(" |\n");
                            if (header) markdown.Append("| ").Append(String.Join(" | ",Enumerable.Repeat("---",cells.Length))).Append(" |\n");
                            header = false;
                            Limit(markdown);
                        }
                        markdown.Append("\n");
                    }
                    Limit(markdown);
                }
                return markdown.ToString().TrimEnd('\n');
            }
        }
        public static string Import(string docxPath)
        {
            using (var input = File.OpenRead(docxPath))
            {
                if (input.Length > 96*MB) throw new InvalidDataException("Word 文件过大，请分开导入。");
                using (var zip = new ZipArchive(input,ZipArchiveMode.Read))
                {
                    if (zip.Entries.Count > 4096) throw new InvalidDataException("Word 文件包含过多条目。");
                    long total = 0;
                    foreach (var entry in zip.Entries)
                    {
                        if (entry.Length > 64*MB || (total += entry.Length) > 192*MB)
                            throw new InvalidDataException("Word 文件解压后过大。");
                    }
                    return new WordReader(zip).Read();
                }
            }
        }
        void Rtf(Stream output)
        {
            using (var writer = new StreamWriter(output, Encoding.ASCII))
            {
                writer.WriteLine(@"{\rtf1\ansi\deff0\uc1{\fonttbl{\f0\fnil\fcharset134 Microsoft YaHei;}{\f1\fmodern Consolas;}}{\colortbl;\red255\green245\blue120;}");
                foreach (var b in blocks)
                {
                    if (b.kind=="table")
                    {
                        foreach (var row in b.rows)
                        {
                            writer.Write(@"\trowd\trgaph80");
                            for (int i=1;i<=row.Length;i++) writer.Write(@"\cellx"+(9000*i/row.Length));
                            writer.Write(@"\pard\intbl\plain\fs21 ");
                            if (row == b.rows[0]) writer.Write(@"\b ");
                            foreach (var cell in row) { RtfParts(writer,cell); writer.Write(@"\cell "); }
                            writer.WriteLine(@"\row");
                        }
                        continue;
                    }
                    writer.Write(@"\pard\plain\fs22\sa145 ");
                    if (b.kind=="h") writer.Write(@"\b\fs"+(40-3*b.level)+" ");
                    if (b.kind=="quote" || Prefix(b)!="") writer.Write(@"\li420 ");
                    RtfText(writer,Prefix(b));
                    RtfParts(writer,b.parts);
                    writer.WriteLine(@"\par");
                }
                writer.Write("}");
            }
        }
    }
}
