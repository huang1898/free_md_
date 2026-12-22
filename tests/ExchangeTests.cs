using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Xml;
using System.Xml.Linq;
using Inkstone;

internal static class ExchangeTests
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
    static void Write(ZipArchive zip, string name, string text)
    {
        using(var writer = new StreamWriter(zip.CreateEntry(name).Open())) writer.Write(text);
    }
    static XElement Read(ZipArchive zip, string name)
    {
        using(var reader = zip.GetEntry(name).Open()) return XElement.Load(reader,LoadOptions.PreserveWhitespace);
    }
    static void VerifyWordPackage(string path)
    {
        using (var file = File.OpenRead(path))
        using (var zip = new ZipArchive(file, ZipArchiveMode.Read))
        {
            foreach (var entry in zip.Entries.Where(e=>e.FullName.EndsWith(".xml") || e.FullName.EndsWith(".rels")))
                Check(Read(zip,entry.FullName)!=null,entry.FullName);
            Check(zip.GetEntry("word/media/image1.png")!=null && zip.GetEntry("word/media/image2.jpg")!=null,"Both pictures embedded");
            var body = Read(zip,"word/document.xml");
            Check(body.Descendants().Any(e=>e.Name.LocalName=="tbl"),"Native Word table");
            Check(body.Descendants().Count(e=>e.Name.LocalName=="drawing")==2,"Word drawings");
        }
    }
    static void DocxTests(string root, string markdown, string source)
    {
        string path = Path.Combine(root,"测试 文档.docx");
        Exchange.Export("docx",path,markdown,source);
        VerifyWordPackage(path);
        int files = Directory.GetFiles(root).Length;
        string result = Exchange.Import(path);
        Check(files == Directory.GetFiles(root).Length,"Import creates no files");
        foreach (string expected in new[]{"# 标题一","## 副标题","普通 **加粗** 和 *斜体*","~~删除线~~","==标记==","- 列表","1. 有序","> 引用",
            "| 表头 | 值 |","| --- | --- |","| 中文 | 2 |","\x60\x60\x60\nvar x = { 1 };\n第二行\n\x60\x60\x60","[搜索](https://example.com/)",
            "![图](data:image/png;base64,","![照片](data:image/jpeg;base64,","[图片：缺少]"})
            Check(result.Contains(expected),"Roundtrip lost: "+expected+"\n"+result);
        Exchange.Export("docx",path,result,null);
        VerifyWordPackage(path);
        string external = Path.Combine(root,"external.docx");
        using (var file = File.Create(external))
        using (var zip = new ZipArchive(file, ZipArchiveMode.Create))
        {
            string ns = "xmlns:w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'";
            Write(zip,"word/document.xml","<w:document "+ns+"><w:body><w:p><w:pPr><w:pStyle w:val='cn2'/></w:pPr><w:r><w:t>外部</w:t></w:r></w:p>"+
                "<w:p><w:pPr><w:numPr><w:ilvl w:val='1'/><w:numId w:val='3'/></w:numPr></w:pPr><w:r><w:t>项目</w:t></w:r></w:p></w:body></w:document>");
            Write(zip,"word/styles.xml","<w:styles "+ns+"><w:style w:styleId='cn2'><w:name w:val='标题 2'/></w:style></w:styles>");
            Write(zip,"word/numbering.xml","<w:numbering "+ns+"><w:abstractNum w:abstractNumId='4'><w:lvl w:ilvl='1'><w:numFmt w:val='bullet'/></w:lvl></w:abstractNum>"+
                "<w:num w:numId='3'><w:abstractNumId w:val='4'/></w:num></w:numbering>");
        }
        Check(Exchange.Import(external)=="## 外部\n\n  - 项目","Word localized headings and numbering");
        using (var file = File.Create(external))
        using (var zip = new ZipArchive(file, ZipArchiveMode.Create))
            Write(zip,"word/document.xml","<!DOCTYPE body [<!ENTITY a 'abc'>]><body>&a;</body>");
        Throws<XmlException>(()=>Exchange.Import(external),"Forbid document type declarations");
        using (var file = File.Create(external))
        using (var zip = new ZipArchive(file, ZipArchiveMode.Create))
            Write(zip,"word/document.xml",new string(' ',16*1024*1024+1));
        Throws<InvalidDataException>(()=>Exchange.Import(external),"Part size limit");
        Throws<IOException>(()=>Exchange.Export("docx",source,markdown,source),"Preserve source");
    }
    static void EpubTests(string root, string markdown, string source)
    {
        string path = Path.Combine(root,"测试.epub");
        Exchange.Export("epub",path,markdown,source);
        byte[] raw = File.ReadAllBytes(path);
        Check(raw[8]==0 && raw[9]==0 && raw[28]==0 && raw[29]==0 && Encoding.ASCII.GetString(raw,30,28)=="mimetypeapplication/epub+zip","Stored first EPUB mimetype");
        using (var file = File.OpenRead(path))
        using (var zip = new ZipArchive(file, ZipArchiveMode.Read))
        {
            foreach(string name in new[]{"META-INF/container.xml","EPUB/nav.xhtml","EPUB/package.opf","EPUB/text.xhtml"})
                Check(Read(zip,name)!=null,name);
            Check(zip.GetEntry("EPUB/media/image1.png")!=null && zip.GetEntry("EPUB/media/image2.jpg")!=null,"EPUB media");
            var body = Read(zip,"EPUB/text.xhtml");
            foreach(string tag in new[]{"h1","h2","a","table","img","ol","ul","code","strong","em","blockquote","mark"})
                Check(body.Descendants().Any(e=>e.Name.LocalName==tag),"EPUB "+tag);
            Check(Read(zip,"EPUB/nav.xhtml").Descendants().Count(e=>e.Name.LocalName=="a")==2,"EPUB navigation");
        }
    }
    static void RtfTests(string root, string markdown, string source)
    {
        string path = Path.Combine(root,"测试.rtf");
        Exchange.Export("rtf",path,markdown,source);
        string content = File.ReadAllText(path);
        foreach(string expected in new[]{@"{\rtf1",@"\pngblip",@"\jpegblip",@"\u20013?",@"\b ",@"\i ",@"\trowd",@"\{ 1 \}",@"\strike "})
            Check(content.Contains(expected),"RTF "+expected);
        Check(content.Last()=='}',"RTF end");
    }
    static void Escapes(string root,string source)
    {
        string markdown = @"# 版本 0\.1

**2\.4\.8** [v0\.2](https://example.org/v0.2) pd_filter_alpha \*literal\* C:\work\doc.md

version:\.1 *a\*b*

| Version | Description | Note |
| --- | --- | --- |
| 0\.1 | data\|value | `0\.2` |
|| `a|b` ||
| 0.2 | end\\| tail |
| 0\.11 | C:\work\doc.md | \*not italic\* |

````text
0\.3
```
0\.4
````";
        foreach (var kind in new[] {"docx","epub","rtf"})
        {
            var path = Path.Combine(root,"escapes."+kind);
            Exchange.Export(kind,path,markdown,source,"正式书名");
            if (kind == "rtf")
            {
                string rtf = File.ReadAllText(path);
                Check(rtf.Contains("0.1") && rtf.Contains("2.4.8") && rtf.Contains("v0.2"), "RTF punctuation escapes");
                Check(rtf.Contains("pd_filter_alpha") && rtf.Contains("*literal*") && rtf.Contains(@"C:\\work\\doc.md"), "RTF literals");
                Check(rtf.Contains(@"0\\.2") && rtf.Contains(@"0\\.3") && rtf.Contains(@"0\\.4"), "RTF code escapes");
                continue;
            }
            bool word = kind=="docx";
            if (word)
            {
                string imported = Exchange.Import(path);
                Check(imported.Contains("````\n0\\.3\n```\n0\\.4\n````"), "Preserve a literal fence during DOCX import");
                Check(imported.Contains("|  | `a|b` |  |"), "A pipe inside inline code remains literal on DOCX import");
                Check(imported.Contains("| 0.2 | end\\\\ | tail |"), "A literal trailing backslash survives a table roundtrip");
                Check(imported.Contains(@"| 0.11 | C:\work\doc.md |"), "Native Windows path stays readable in a table");
            }
            using (var file = File.OpenRead(path))
            using (var zip = new ZipArchive(file, ZipArchiveMode.Read))
            {
                var body = Read(zip,word?"word/document.xml":"EPUB/text.xhtml");
                if (!word) Check(Read(zip,"EPUB/package.opf").Descendants().Single(e=>e.Name.LocalName=="title").Value=="正式书名", "EPUB title uses destination name");
                Check(body.Value.Contains("版本 0.1") && body.Value.Contains("2.4.8 v0.2"), kind+" punctuation escapes");
                Check(body.Value.Contains("version:.1 a*b"),kind+" escaped punctuation inside emphasis and after a colon");
                Check(body.Value.Contains(@"pd_filter_alpha *literal* C:\work\doc.md"),kind+" preserve plain identifiers and paths");
                var rows = body.Descendants().Where(e=>e.Name.LocalName=="tr").Select(row=>row.Elements()
                    .Where(c=>c.Name.LocalName=="tc" || c.Name.LocalName=="td" || c.Name.LocalName=="th")
                    .Select(c=>c.Value).ToArray()).ToArray();
                Check(rows.Length==5,kind+" table row count");
                Check(rows[4].SequenceEqual(new[]{"0.11",@"C:\work\doc.md","*not italic*"}),kind+" preserve Windows path in table");
                Check(rows[1].SequenceEqual(new[]{"0.1","data|value",@"0\.2"}),kind+" escaped pipe, period and literal code");
                Check(rows[2].SequenceEqual(new[]{"","a|b",""}),kind+" empty edge cells and pipe in code");
                Check(rows[3].SequenceEqual(new[]{"0.2",@"end\","tail"}),kind+" even backslashes before delimiter");
                Check(body.Value.Contains(@"0\.3") && body.Value.Contains("```") && body.Value.Contains(@"0\.4"),kind+" long code fence");
            }
        }
    }
    static int Main()
    {
        string root = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"Inkstone-Exchange-"+Guid.NewGuid().ToString("N"))).FullName;
        try
        {
            string source = Path.Combine(root,"中文.md");
            var markdown = "# 标题一\n\n## 副标题\n\n普通 **加粗** 和 *斜体*，~~删除线~~ 和 ==标记==\n\n"+
                "- 列表\n- 第二项\n\n1. 有序\n2. 下一条\n\n> 引用\n\n"+
                "| 表头 | 值 |\n| :--- | ---: |\n| 中文 | 2 |\n\n"+
                "\x60\x60\x60js\nvar x = { 1 };\n第二行\n\x60\x60\x60\n\n[搜索](https://example.com/)\n\n"+
                "![图](测试 图片.png)\n\n![照片](照片.jpg)\n\n![缺少](https://example.com/none.png)";
            File.WriteAllText(source,markdown);
            using (var bitmap = new Bitmap(64,48))
            {
                bitmap.Save(Path.Combine(root,"测试 图片.png"),ImageFormat.Png);
                bitmap.Save(Path.Combine(root,"照片.jpg"),ImageFormat.Jpeg);
            }
            DocxTests(root,markdown,source);
            EpubTests(root,markdown,source);
            RtfTests(root,markdown,source);
            Escapes(root,source);
            Check(File.ReadAllText(source)==markdown,"Original intact");
            Check(Directory.GetFiles(root,"*.tmp").Length==0,"No temp files left");
            Console.WriteLine("Exchange: {0} checks passed.",count);
            return 0;
        }
        catch(Exception e) { Console.Error.WriteLine(e); return 1; }
        finally { Directory.Delete(root, true); }
    }
}
