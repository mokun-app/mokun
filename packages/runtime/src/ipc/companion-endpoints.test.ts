import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";

import {
  ListenerHostNames,
  listenerEndpoints,
  type NetworkInterfaces
} from "./companion-endpoints.js";

function nic(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    netmask: "255.255.255.0",
    family: "IPv4",
    mac: "00:00:00:00:00:00",
    internal,
    cidr: `${address}/24`
  };
}

const ipv6: NetworkInterfaceInfo = {
  address: "fd7a:115c:a1e0::1",
  netmask: "ffff:ffff:ffff:ffff::",
  family: "IPv6",
  mac: "00:00:00:00:00:00",
  internal: false,
  cidr: "fd7a:115c:a1e0::1/64",
  scopeid: 0
};

const interfaces: NetworkInterfaces = {
  lo0: [nic("127.0.0.1", true)],
  utun3: [nic("100.100.1.10"), ipv6],
  en0: [nic("192.168.1.20"), nic("169.254.8.8")],
  en1: [nic("10.0.0.5"), nic("192.168.1.20")],
  gone: undefined
};

describe("listenerEndpoints", () => {
  it("is empty for a loopback bind", () => {
    for (const bindHost of ["127.0.0.1", "::1", "localhost"]) {
      expect(listenerEndpoints({ bindHost, port: 8790, interfaces })).toEqual([]);
    }
  });

  it("names just the address of a specific bind", () => {
    expect(listenerEndpoints({ bindHost: "192.168.1.20", port: 8790, interfaces })).toEqual([
      "https://192.168.1.20:8790"
    ]);
  });

  it("lists LAN first, then tailnet, without loopback, link-local, IPv6 or duplicates", () => {
    for (const bindHost of ["0.0.0.0", "::"]) {
      expect(listenerEndpoints({ bindHost, port: 8790, interfaces })).toEqual([
        "https://192.168.1.20:8790",
        "https://10.0.0.5:8790",
        "https://100.100.1.10:8790"
      ]);
    }
  });

  it("lists a tailnet name before its address and never names a LAN address", () => {
    const names = new Map([
      ["100.100.1.10", "studio-mac.example-tailnet.ts.net"],
      ["192.168.1.20", "lan-name.example.test"]
    ]);
    expect(listenerEndpoints({ bindHost: "0.0.0.0", port: 8790, interfaces, names })).toEqual([
      "https://192.168.1.20:8790",
      "https://10.0.0.5:8790",
      "https://studio-mac.example-tailnet.ts.net:8790",
      "https://100.100.1.10:8790"
    ]);
  });
});

describe("ListenerHostNames", () => {
  it("names only non-private addresses, keeps a clean DNS name and skips failures", async () => {
    const asked: string[] = [];
    const names = new ListenerHostNames(async (address) => {
      asked.push(address);
      if (address === "100.100.1.10") return ["not a name", "Studio-Mac.example-tailnet.ts.net."];
      if (address === "100.100.1.11") return ["localhost"];
      throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    });
    await names.refresh(["192.168.1.20", "100.100.1.10", "100.100.1.11", "100.100.1.12"]);
    expect(asked).toEqual(["100.100.1.10", "100.100.1.11", "100.100.1.12"]);
    expect([...names.current]).toEqual([["100.100.1.10", "studio-mac.example-tailnet.ts.net"]]);
  });

  it("shares one lookup between concurrent refreshes and drops names that went away", async () => {
    let answer = ["studio-mac.example-tailnet.ts.net"];
    let calls = 0;
    const names = new ListenerHostNames(async () => {
      calls += 1;
      return answer;
    });
    await Promise.all([names.refresh(["100.100.1.10"]), names.refresh(["100.100.1.10"])]);
    expect(calls).toBe(1);
    answer = [];
    await names.refresh(["100.100.1.10"]);
    expect(names.current.size).toBe(0);
  });

  it("keeps the last name of an address whose lookup fails", async () => {
    let down = false;
    const names = new ListenerHostNames(async () => {
      if (down) throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
      return ["studio-mac.example-tailnet.ts.net"];
    });
    await names.refresh(["100.100.1.10"]);
    down = true;
    await names.refresh(["100.100.1.10", "100.100.1.11"]);
    expect([...names.current]).toEqual([["100.100.1.10", "studio-mac.example-tailnet.ts.net"]]);
    await names.refresh(["100.100.1.11"]);
    expect(names.current.size).toBe(0);
  });
});
