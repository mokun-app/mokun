import { describe, expect, it } from "vitest";
import { offerableHosts } from "./command-hosts.js";

describe("offerableHosts", () => {
  it("names the hosts a line spells out as URLs", () => {
    expect(offerableHosts("curl -s https://Events.example.org/health | head -5", [])).toEqual([
      "events.example.org"
    ]);
    expect(
      offerableHosts("cd api && curl 'https://a.example.org/x' && curl http://b.example.org", [])
    ).toEqual(["a.example.org", "b.example.org"]);
  });

  it("reads the host the request goes to, not what is written before an @", () => {
    expect(offerableHosts("curl https://a.example.org@b.example.net/", [])).toEqual([
      "b.example.net"
    ]);
  });

  it("leaves out what is open already or no grant can open", () => {
    expect(offerableHosts("curl https://a.example.org", ["a.example.org"])).toEqual([]);
    expect(offerableHosts("curl http://localhost:3000/health", [])).toEqual([]);
    expect(offerableHosts("curl http://127.0.0.1:3000/", [])).toEqual([]);
    expect(offerableHosts("npm view left-pad --registry https://registry.npmjs.org/", [])).toEqual(
      []
    );
    expect(offerableHosts("curl http://169.254.169.254/latest", [])).toEqual([]);
  });

  it("names nothing for text that only mentions an address or builds one", () => {
    expect(offerableHosts("echo https://a.example.org", [])).toEqual([]);
    expect(offerableHosts('git commit -m "see https://a.example.org"', [])).toEqual([]);
    expect(offerableHosts("curl https://$HOST/x", [])).toEqual([]);
    expect(offerableHosts("npm test", [])).toEqual([]);
  });

  it("leaves a line with many hosts to the sandbox", () => {
    const line = ["a", "b", "c", "d"]
      .map((name) => `curl https://${name}.example.org`)
      .join(" && ");
    expect(offerableHosts(line, [])).toEqual([]);
  });
});
