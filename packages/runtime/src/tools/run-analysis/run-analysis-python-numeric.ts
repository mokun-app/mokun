/**
 * Python source for the figure reader `_coerce` runs on every text cell: the
 * port of `numericCore` (utils/text-utils.ts), so a sheet reads the same in
 * the TypeScript readers and in the analysis sandbox. Code points are written
 * as \u escapes so the program text stays ASCII-safe on any locale.
 */
export const PYTHON_FIGURE_READER = String.raw`
_CURRENCY = r"(?:R\$|[A-Z]{3}|[\u5186\u5713\u5143\uc6d0]|kr|z\u0142|K\u010d|Ft|\u043b\u0432|\u0440\u0443\u0431\.?)"
_FIGURE_MARKS = {0x66b: ".", 0x66c: ",", 0xff0c: ",", 0xff0e: "."}
_FIGURE_SIGN = re.compile(r"([-+\u2212\u2013\u25b3\u25b2])\s?")
_FIGURE_GROUP = re.compile(r"(?<=[0-9])[ \u00a0\u202f\u2009'\u2019](?=[0-9]{3}(?![0-9]))")
_FIGURE_LAKH = re.compile(r"[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3}(?=\.[0-9]+\Z|\Z)")

def _figure_sign(text):
    match = _FIGURE_SIGN.match(text)
    if not match:
        return "", text
    return ("" if match.group(1) == "+" else "-"), text[match.end():]

def _figure_currency(text):
    lead = re.match(_CURRENCY + r"\s?", text)
    if lead:
        text = text[lead.end():]
    elif text and unicodedata.category(text[0]) == "Sc":
        text = text[2 if text[1:2].isspace() else 1:]
    tail = re.search(r"\s?" + _CURRENCY + r"\Z", text)
    if tail:
        return text[:tail.start()].strip()
    if text and unicodedata.category(text[-1]) == "Sc":
        text = text[:-2] if text[-2:-1].isspace() else text[:-1]
    return text.strip()

def _figure(raw):
    # The one figure in a cell: digits of any script, currency marks, signs
    # written - or as triangles, grouping by spaces / apostrophes / lakh pairs.
    # What is left is sign, digits, "." and ","; the column's decimal rule
    # decides the rest. None: not one figure (a percent stays text: 12 or
    # 0.12 is the caller's call).
    text = re.sub(r"\d", lambda m: str(int(m.group())), raw).translate(_FIGURE_MARKS).strip()
    if text.endswith(("%", "\uff05")):
        return None
    sign, text = _figure_sign(text)
    text = _figure_currency(text)
    if not sign:
        sign, text = _figure_sign(text)
    text = _FIGURE_GROUP.sub("", text)
    if _FIGURE_LAKH.match(text):
        text = text.replace(",", "")
    if not re.fullmatch(r"[0-9][0-9.,]*(?:[eE][+-]?[0-9]+)?", text) or text[-1] in ".,":
        return None
    return sign + text

def _cell_figure(value):
    text = str(value)
    figure = _figure(text)
    return text if figure is None else figure
`;
