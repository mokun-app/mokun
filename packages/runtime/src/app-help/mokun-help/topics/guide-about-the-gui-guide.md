# About the GUI Guide

A complete reference for the Mokun macOS app. Windows and Linux use the Tauri client in `apps/tauri-gui`, which talks to the same runtime and follows the Mac app; this guide describes the Mac app.

**Updates.** The Mac app is signed with a Developer ID, notarized by Apple and updates itself (app menu → **Check for Updates…**); the Windows app updates itself too. Both show what is new before they install an update. Linux has no self-update: install the new `.deb` or `.rpm` over the old one. The Windows installer has no Windows certificate yet, so SmartScreen may warn on the first run.
