import { describe, expect, it } from "vitest";

import { windowsSandboxChildEnv } from "./spawn-plan-windows.js";

describe("windows sandbox child environment", () => {
  const userEnv = {
    JAVA_HOME: "C:\\Java",
    R_LIBS_USER: "C:\\Users\\dev\\R\\lib",
    Path: "C:\\user\\bin",
    TEMP: "C:\\Users\\dev\\AppData\\Local\\Temp",
    TMP: "C:\\Users\\dev\\AppData\\Local\\Temp",
    USERNAME: "dev",
    USERDOMAIN: "BOX",
    HTTPS_PROXY: "http://corp:3128",
    https_proxy: "http://corp:3128",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_GLOBAL: "C:\\Users\\dev\\.gitconfig",
    USERPROFILE: "C:\\Users\\dev",
    APPDATA: "C:\\Users\\dev\\AppData\\Roaming",
    LOCALAPPDATA: "C:\\Users\\dev\\AppData\\Local",
    HOMEDRIVE: "C:",
    HOMEPATH: "\\Users\\dev"
  };
  const proxy = { HTTPS_PROXY: "http://127.0.0.1:60089" };

  it("forwards the user's variables and keeps out what the library or the account owns", () => {
    const { full } = windowsSandboxChildEnv(userEnv, proxy, true);
    expect(full).toMatchObject({
      JAVA_HOME: "C:\\Java",
      GIT_CONFIG_GLOBAL: "C:\\Users\\dev\\.gitconfig"
    });
    for (const owned of ["Path", "TEMP", "TMP", "USERNAME", "USERDOMAIN", "GIT_CONFIG_COUNT"]) {
      expect(full).not.toHaveProperty(owned);
    }
    expect(full).not.toHaveProperty("https_proxy");
    expect(full.HTTPS_PROXY).toBe("http://127.0.0.1:60089");
  });

  it("points the profile at the user only while the profile read grant is current", () => {
    expect(windowsSandboxChildEnv(userEnv, undefined, true).full).toMatchObject({
      USERPROFILE: "C:\\Users\\dev",
      LOCALAPPDATA: "C:\\Users\\dev\\AppData\\Local",
      HOMEPATH: "\\Users\\dev"
    });
    const absent = windowsSandboxChildEnv(userEnv, undefined, false);
    for (const name of ["USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH"]) {
      expect(absent.full).not.toHaveProperty(name);
    }
    expect(absent.full).toHaveProperty("JAVA_HOME");
  });

  it("defaults libcurl to OpenSSL unless the user chose a backend", () => {
    expect(windowsSandboxChildEnv({}, undefined, false).full.CURL_SSL_BACKEND).toBe("openssl");
    const own = windowsSandboxChildEnv({ curl_ssl_backend: "schannel" }, undefined, false);
    expect(own.full).toEqual({ curl_ssl_backend: "schannel" });
    expect(own.lean).toEqual({ curl_ssl_backend: "schannel" });
  });

  it("keeps only profile, curl and proxy variables in the lean set", () => {
    const { lean } = windowsSandboxChildEnv(userEnv, proxy, true);
    expect(Object.keys(lean).sort()).toEqual(
      [
        "APPDATA",
        "CURL_SSL_BACKEND",
        "HOMEDRIVE",
        "HOMEPATH",
        "HTTPS_PROXY",
        "LOCALAPPDATA",
        "USERPROFILE"
      ].sort()
    );
  });
});
