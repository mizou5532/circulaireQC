import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractImgSrcFromHtml, isEmbeddedImage } from "../pasted-image";

describe("image collée d'une page Web", () => {
  it("trouve l'adresse, en version sécurisée et sans code HTML", () => {
    assert.equal(
      extractImgSrcFromHtml('<meta charset="utf-8"><img class="p" src="http://exemple.ca/lait.jpg?a=1&amp;b=2" alt="Lait">'),
      "https://exemple.ca/lait.jpg?a=1&b=2"
    );
    assert.equal(extractImgSrcFromHtml("<IMG alt='' src='data:image/png;base64,AAAA'>"), "data:image/png;base64,AAAA");
  });

  it("refuse ce qui n'est pas une image du Web", () => {
    assert.equal(extractImgSrcFromHtml('<img src="javascript:alert(1)">'), null);
    assert.equal(extractImgSrcFromHtml('<img src="/lait.jpg">'), null);
    assert.equal(extractImgSrcFromHtml("<p>lait</p>"), null);
    assert.equal(extractImgSrcFromHtml(""), null);
    assert.equal(extractImgSrcFromHtml(null), null);
  });

  it("sait si l'image est gardée dans le profil ou reste sur son site", () => {
    assert.equal(isEmbeddedImage("data:image/webp;base64,AAAA"), true);
    assert.equal(isEmbeddedImage("https://exemple.ca/lait.jpg"), false);
    assert.equal(isEmbeddedImage(null), false);
  });
});
