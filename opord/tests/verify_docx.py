#!/usr/bin/env python3
"""Independent check of a generated OPORD .docx with python-docx + lxml. Prints one JSON object."""
import json, re, sys, zipfile
from lxml import etree
import docx

path = sys.argv[1]
out = {}
z = zipfile.ZipFile(path)
out["zip_ok"] = z.testzip() is None
for name in z.namelist():
    if name.endswith(".xml") or name.endswith(".rels"):
        etree.fromstring(z.read(name))  # raises if not well-formed
out["xml_well_formed"] = True
d = docx.Document(path)
out["tables"] = len(d.tables)
out["table_rows"] = [len(t.rows) for t in d.tables]
out["images"] = len([n for n in z.namelist() if n.startswith("word/media/")])
doc_xml = z.read("word/document.xml").decode("utf8")
out["highlights"] = len(re.findall(r"<w:highlight\s", doc_xml))
out["unfilled_placeholders"] = len(re.findall(r"<w:t[^>]*>\[[A-Za-z][^\]<]*\]</w:t>", doc_xml))
out["footer_has_page_field"] = "PAGE" in z.read("word/footer1.xml").decode("utf8")
out["drawings"] = doc_xml.count("<w:drawing")
out["checkboxes"] = doc_xml.count("w14:checkbox") or doc_xml.count("<w:sdt>")
out["text_chars"] = sum(len(p.text) for p in d.paragraphs) + sum(len(c.text) for t in d.tables for r in t.rows for c in r.cells)
print(json.dumps(out))
