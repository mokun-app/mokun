// The board of the whiteboard Short: a page of the real editor, built the way the app builds one
// when the model sends a board and then its arrows. Everybody and every sum on it is invented.
import { buildWhiteboardDocument } from "../../packages/runtime/src/whiteboard/whiteboard-document.js";
import { WHITEBOARD_EDITOR_BUNDLE } from "../../packages/runtime/src/whiteboard/whiteboard-editor-bundle.generated.js";
import { applyWhiteboardOps } from "../../packages/runtime/src/whiteboard/whiteboard-ops.js";
import { normalizeWhiteboardSpec } from "../../packages/runtime/src/whiteboard/whiteboard-spec.js";

const box = (x, y, w, h) => ({ x, y, w, h });
const note = (sticky, color, x, y) => ({ sticky, color, size: 21, ...box(x, y, 170, 170) });
const task = (card, assignee, due, color, y) => ({
  ...{ card, assignee, due, color },
  ...box(20, y, 250, 104)
});
const house = (text, x, y, color) => ({
  ...{ shape: "roundRect", text, color, size: 16 },
  ...box(x, y, 92, 74)
});
// A pen line lies in board pixels, also inside a frame: one loose loop around the band.
const loop = {
  points: Array.from({ length: 40 }, (_, i) => {
    const turn = -0.6 + (i / 39) * 6.9;
    return {
      x: Math.round(1330 + Math.cos(turn) * (92 + i * 0.5)),
      y: Math.round(1086 + Math.sin(turn) * (52 + i * 0.35))
    };
  }),
  color: "#e8684f",
  width: 5
};
const tree = (x, y) => ({ shape: "ellipse", color: "#b2dfb5", ...box(x, y, 44, 44) });

const { spec: start } = normalizeWhiteboardSpec({
  title: "Street party",
  frames: [
    {
      name: "To do",
      ...box(0, 830, 290, 500),
      elements: [
        task("Ask the town to close the road", "Mara", "2027-04-12", "#e8684f", 20),
        task("Borrow two grills", "Jonas", "2027-05-20", "#eba06a", 138),
        task("Print the flyer", "Ayla", "2027-05-24", "#eba06a", 256),
        task("Book the band", "Theo", "2027-05-02", "#eba06a", 374)
      ]
    },
    {
      name: "Done",
      ...box(314, 830, 290, 500),
      elements: [task("Pick a date", "Mara", "2027-03-01", "#7fb68a", 20)]
    },
    {
      name: "Where things go",
      ...box(650, 830, 830, 500),
      elements: [
        { shape: "rect", color: "#dcd7cf", ...box(0, 208, 830, 96) },
        house("No. 2", 40, 96, "#fbe0c8"),
        house("No. 4", 190, 96, "#d0ebff"),
        house("No. 6", 340, 96, "#fbe0c8"),
        house("No. 8", 640, 96, "#e5dbff"),
        house("No. 1", 40, 342, "#d3f9d8"),
        house("No. 3", 340, 342, "#fcc2d7"),
        house("No. 5", 490, 342, "#fbe0c8"),
        house("No. 7", 700, 342, "#d0ebff"),
        ...[tree(145, 340), tree(290, 100), tree(590, 100), tree(445, 360), tree(640, 372)],
        { emoji: "🔥", ...box(110, 226, 58, 58) },
        { emoji: "🥗", ...box(200, 226, 58, 58) },
        { emoji: "🪑", ...box(330, 226, 58, 58) },
        { emoji: "🪑", ...box(400, 226, 58, 58) },
        { emoji: "🎸", ...box(650, 226, 58, 58) },
        {
          shape: "callout",
          text: "Band plays here",
          color: "#fef3bd",
          size: 17,
          ...box(480, 20, 170, 66)
        },
        loop,
        { text: "Power from No. 8", size: 20, color: "#e8684f", ...box(610, 430, 200, 40) }
      ]
    },
    {
      name: "What if it rains?",
      ...box(0, 1390, 900, 400),
      elements: [
        {
          shape: "roundRect",
          text: "Check the forecast on Friday",
          color: "#d0ebff",
          size: 19,
          ...box(30, 140, 190, 110)
        },
        { shape: "diamond", text: "Rain?", color: "#fef3bd", size: 22, ...box(320, 115, 180, 160) },
        {
          shape: "roundRect",
          text: "Party on the street",
          color: "#d3f9d8",
          size: 19,
          ...box(640, 40, 210, 100)
        },
        {
          shape: "roundRect",
          text: "Move to the school hall",
          color: "#fcc2d7",
          size: 19,
          ...box(640, 260, 210, 100)
        }
      ]
    },
    {
      name: "Money",
      ...box(946, 1390, 534, 400),
      elements: [
        {
          table: [
            ["What", "Who", "Cost"],
            ["Band", "Theo", "€180"],
            ["Drinks", "Jonas", "€120"],
            ["Flyers", "Ayla", "€35"],
            ["Left over", "", "€65"]
          ],
          header: true,
          fontSize: 20,
          ...box(24, 24, 486, 260)
        },
        { text: "€50 per house, eight houses", size: 22, bold: true, ...box(24, 312, 480, 40) }
      ]
    }
  ],
  elements: [
    note("Bring your own chair", "yellow", 20, 30),
    note("Swap table for old books", "blue", 20, 560),
    note("Can we borrow the school's tent?", "pink", 1290, 20),
    note("Quiz for the kids", "green", 1290, 580)
  ]
});

const { spec, errors } = applyWhiteboardOps(start, [
  {
    op: "add",
    frame: "board",
    mindmap: "Street party",
    ...{ x: 205, y: 205 },
    children: [
      { text: "Food", children: ["Two grills", "Salad table", "Cake stand"] },
      { text: "Music", children: ["Band from 6 pm", "Playlist before"] },
      { text: "Kids", children: ["Chalk on the road", "Quiz", "Water slide"] },
      { text: "Neighbours", children: ["Flyer in every box", "Ask No. 7 first"] },
      { text: "Rules", children: ["Road closed 2 to 10", "Quiet after 10"] }
    ]
  },
  { op: "connect", from: "Check the forecast on Friday", to: "Rain?", shape: "elbow", width: 3 },
  {
    op: "connect",
    from: "Rain?",
    to: "Party on the street",
    label: "No",
    shape: "elbow",
    width: 3
  },
  {
    op: "connect",
    from: "Rain?",
    to: "Move to the school hall",
    label: "Yes",
    shape: "elbow",
    width: 3
  }
]);
if (errors.length > 0) throw new Error(JSON.stringify(errors));

export const boardPage = () =>
  buildWhiteboardDocument(spec, { boardId: "street-party", bundle: WHITEBOARD_EDITOR_BUNDLE });
