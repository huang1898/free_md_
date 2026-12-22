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
        using(var reader = zip.GetEntry(name).Open()) return XElement.Load(reader);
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
            Check(File.ReadAllText(source)==markdown,"Original intact");
            Check(Directory.GetFiles(root,"*.tmp").Length==0,"No temp files left");
            Console.WriteLine("Exchange: {0} checks passed.",count);
            return 0;
        }
        catch(Exception e) { Console.Error.WriteLine(e); return 1; }
        finally { Directory.Delete(root, true); }
    }
}
