# Getting started

### Installation

```bash
npm install && npm run build
./scripts/bundle-runtime.sh
```

Open `packages/swift-gui/Mokun.xcodeproj` in Xcode and press **Cmd+R**. See Development.md for the full build and install steps.

`bundle-runtime.sh` stages the pinned, checksum-verified Node.js release (`scripts/stage-node.mjs`) into the app's resources; the app uses that bundled Node first and otherwise looks in Homebrew (`/opt/homebrew/bin`), `/usr/local/bin`, `/usr/bin`, nvm and fnm.

### Workspace

The sidebar lists every project in one **Projects** tree, with its chats underneath. In Code mode:

- **Open folder…** (⌘O, or the **+** of the Projects section) adds a repo folder; on the Mac a folder also opens when you drop it on the Mokun icon in the Dock, choose **Open With** in the Finder or run `open -a Mokun <folder>`; with no workspace open, the Code tab shows a start page with a prompt box and the folder it starts in
- Click a project row to open its home (Chats, Changes, Knowledge, Settings); the row's **Project actions** menu opens project settings, reveals the folder or archives the project
- The last-used workspace is reopened on launch
