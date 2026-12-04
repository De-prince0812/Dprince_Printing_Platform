import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { crc32 } from "node:zlib";

import { validateUploadedFile } from "./file.validator.js";

const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">';
const svg = (body) => Buffer.from(`${SVG_OPEN}${body}</svg>`);
const check = (buffer, name = "design.svg") =>
  validateUploadedFile({ buffer, originalFilename: name });

// Builds a small, valid ZIP in memory (stored, no compression).
const makeZip = (entries) => {
  const locals = [];
  const centrals = [];
  let offset = 0;
  let count = 0;

  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name);
    const data = Buffer.from(content);
    const crc = crc32(data) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);

    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
    count += 1;
  }

  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, centralBuf, end]);
};

describe("SVG files that must be accepted", () => {
  const accepted = [
    ["a plain SVG", svg('<rect width="10" height="10"/>')],
    [
      "an XML declaration and a comment before the SVG",
      Buffer.from(`<?xml version="1.0"?>\n<!-- made by a designer -->\n${SVG_OPEN}<rect/></svg>\n`),
    ],
    ["a byte-order mark", Buffer.from(`\uFEFF${SVG_OPEN}<rect/></svg>`)],
    ["a gradient fill using url(#id)", svg('<defs><linearGradient id="g"/></defs><rect fill="url(#g)"/>')],
    ["a stylesheet using url(#id)", svg("<style>.a{fill:url(#g)}</style>")],
    ["a use element pointing inside the file", svg('<use xlink:href="#shape"/>')],
    ["an embedded PNG picture", svg('<image href="data:image/png;base64,AAAA"/>')],
  ];

  for (const [label, buffer] of accepted) {
    it(`accepts ${label}`, async () => {
      const result = await check(buffer);
      assert.equal(result.fileFormat, "svg");
    });
  }
});

describe("SVG files that must be refused", () => {
  const refused = [
    ["an HTML page containing an SVG", Buffer.from(`<html><body>${SVG_OPEN}</svg></body></html>`), /Invalid SVG/],
    ["text before the SVG", Buffer.from(`hello ${SVG_OPEN}</svg>`), /Invalid SVG/],
    ["a script element", svg("<script>alert(1)</script>"), /scripts/],
    ["an event handler", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"></svg>'), /event handlers/],
    ["a foreignObject", svg("<foreignObject><div/></foreignObject>"), /embedded web content/],
    ["an iframe", svg('<iframe src="x"/>'), /embedded web content/],
    ["an external image link", svg('<image href="https://evil.example/x.png"/>'), /external content/],
    ["an external xlink", svg('<image xlink:href="http://evil.example/x.png"/>'), /external content/],
    ["an entity-encoded javascript link", svg('<a href="java&#115;cript:alert(1)"><rect/></a>'), /script links/],
    ["a javascript link broken by a tab", svg('<a href="java\tscript:alert(1)"><rect/></a>'), /script links/],
    ["an animated javascript link", svg('<a><animate attributeName="href" values="javascript:alert(1)"/></a>'), /script links/],
    ["a stylesheet @import", svg('<style>@import "x.css";</style>'), /external content/],
    ["an external CSS url()", svg("<style>.a{background:url(https://evil.example/a.png)}</style>"), /external content/],
    ["a nested SVG picture", svg('<image href="data:image/svg+xml;base64,AAAA"/>'), /external content/],
  ];

  for (const [label, buffer, message] of refused) {
    it(`refuses ${label}`, async () => {
      await assert.rejects(check(buffer), message);
    });
  }
});

describe("file names", () => {
  const pdf = Buffer.from("%PDF-1.7\nSample PDF content");

  for (const name of ["pdf", ".pdf", "report."]) {
    it(`refuses the name "${name}", which has no usable extension`, async () => {
      await assert.rejects(
        validateUploadedFile({ buffer: pdf, originalFilename: name }),
        /extension/
      );
    });
  }
});

describe("DOCX files", () => {
  const base = {
    "[Content_Types].xml": "<Types/>",
    "word/document.xml": "<w:document/>",
  };

  it("accepts a normal document", async () => {
    const result = await check(makeZip(base), "letter.docx");
    assert.equal(result.fileFormat, "docx");
  });

  it("refuses a document containing a macro project", async () => {
    await assert.rejects(
      check(makeZip({ ...base, "word/vbaProject.bin": "macro" }), "letter.docx"),
      /macros or ActiveX/
    );
  });

  it("refuses a document containing ActiveX controls", async () => {
    await assert.rejects(
      check(makeZip({ ...base, "word/activeX/activeX1.xml": "<ax/>" }), "letter.docx"),
      /macros or ActiveX/
    );
  });
});