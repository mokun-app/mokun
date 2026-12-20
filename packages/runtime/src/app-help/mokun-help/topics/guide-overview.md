# Overview

The Mokun macOS app is a native SwiftUI application (**macOS Tahoe 26+**, Apple Silicon only). It launches the Node.js runtime as a child process, connects to it over an authenticated local HTTP/WebSocket IPC channel (`127.0.0.1`, per-launch token), and renders the full agent experience — chat, sessions, settings, memory, skills, MCP, DocSync and backup — in a single native window. One runtime hosts several chats at once: switching chats never stops a running one.

No browser. No Electron. No network traffic to external services except your configured LLM provider and the tools you use (web search, MCP servers, downloads).
