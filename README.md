<p align="center">
  <img src="src-tauri/icons/icon.png" width="104" alt="">
</p>
<h1 align="center">Folder</h1>
<p align="center">A local library for links, notes, code, and files.<br>Save something now. Sort it into a collection later.</p>
<p align="center">
  <a href="https://github.com/the-25/Folder/releases/latest/download/Folder.exe"><strong>Download for Windows x64</strong></a>
  · <a href="#quick">See Quick in action</a>
  · <a href="https://github.com/the-25/Folder/releases">All releases</a>
  · <a href="README.ru.md">Русский</a>
</p>

![A Folder library with a mountain photo, a packing checklist, a code snippet, and a hiking plan](docs/board-en.png)

## Quick

Press **Ctrl + Shift + Space** while Folder is running, even when you’re working in another app. Paste a link or type a note, then press **Enter**. Your new item appears in the recent list. Select it to open it in your library.

![Saving a reminder to pack a tripod in Quick and returning to the library](docs/quick-en.gif)

| Action | Shortcut |
| --- | --- |
| Open Quick | Ctrl + Shift + Space |
| Save in Quick | Enter |
| Start a new line | Shift + Enter |
| Hide Quick and keep your draft until you quit Folder | Esc |
| Search the library | Ctrl + K |
| Add an item in the library | Ctrl + N |

In **Settings**, you can open Quick, change or disable its shortcut, and hide recent items. The library and Quick each have their own appearance settings.

## What you can save

- **Links, code, and colors.** Paste directly into the library. Folder chooses a card layout and keeps the original text.
- **Notes and checklists.** Plan a trip and check off tasks right on the card.
- **Files and folders.** Drag them into the library. Folder stores directories as ZIP archives and can preview images, video, audio, and several document formats.

Search by text, filter by type, mark favorites, or drag cards into collections. You can restore deleted items from the trash.

## Get started on Windows

1. Download [Folder.exe](https://github.com/the-25/Folder/releases/latest/download/Folder.exe) and put it in a dedicated folder you can write to.
2. Run the app. It requires the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Windows may show a warning because the executable is unsigned.
3. To update, quit Folder and replace only the executable. Keep the adjacent `app-data` directory.

## Your data

Folder stores your library locally in IndexedDB and interface preferences in localStorage. There’s no cloud sync. To generate link previews, Folder may automatically fetch a site’s homepage, icon, and preview image over HTTPS. These requests omit the saved URL’s path and query parameters. The full link opens in your browser only when you choose to open it.

<details>
<summary><strong>Build from source</strong></summary>

Folder uses React, TypeScript, Vite, and Tauri 2. On Windows, install Node.js 22.12+ with npm, Rust 1.92+ with Cargo, MSVC Build Tools, the Windows SDK, and WebView2.

Run the development app from the repository root.

```sh
npm ci
npm run tauri -- dev
```

Build the frontend, run the Rust tests, and compile the desktop app without an installer.

```sh
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --no-bundle
```

The portable v0.1.1 release sets Tauri’s `app.appDirectoriesOverride` to `./app-data`. A standard source build uses the default application data directory. The internal identifier `app.stash.desktop` preserves compatibility with earlier builds.

</details>

<sub>Interface icons by <a href="https://lucide.dev/">Lucide</a> and <a href="https://simpleicons.org/">Simple Icons</a>. Mountain photo from <a href="https://images.unsplash.com/photo-1464822759023-fed622ff2c3b">Unsplash</a>.</sub>
