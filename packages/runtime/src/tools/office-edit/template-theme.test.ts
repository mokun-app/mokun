import { describe, expect, it } from "vitest";

import { parseThemeScheme } from "./template-theme.js";

const theme = `<a:theme xmlns:a="x" name="Northwind Theme"><a:themeElements><a:clrScheme name="Northwind">
<a:dk1><a:sysClr val="windowText" lastClr="101820"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
<a:dk2><a:srgbClr val="1f3a5f"/></a:dk2><a:lt2><a:srgbClr val="EEF2F6"/></a:lt2>
<a:accent1><a:srgbClr val="E4572E"/></a:accent1><a:accent2><a:srgbClr val="17BEBB"/></a:accent2>
<a:hlink><a:srgbClr val="0B6FB5"/></a:hlink><a:folHlink><a:srgbClr val="6B4C9A"/></a:folHlink>
</a:clrScheme><a:fontScheme name="Northwind"><a:majorFont><a:latin typeface="Northwind Display"/></a:majorFont>
<a:minorFont><a:latin typeface="Northwind Text"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`;

describe("parseThemeScheme", () => {
  it("reads every declared color slot and the major / minor Latin fonts", () => {
    expect(parseThemeScheme(theme)).toEqual({
      name: "Northwind Theme",
      colors: {
        dk1: "101820",
        lt1: "FFFFFF",
        dk2: "1F3A5F",
        lt2: "EEF2F6",
        accent1: "E4572E",
        accent2: "17BEBB",
        hlink: "0B6FB5",
        folHlink: "6B4C9A"
      },
      headingFont: "Northwind Display",
      bodyFont: "Northwind Text"
    });
  });

  it("reads nothing from a part without a theme", () => {
    expect(parseThemeScheme("<p:presentation/>")).toEqual({ colors: {} });
  });
});
