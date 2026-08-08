// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { classifyIpAddress, validateTargetUrl } from "../index.js";

describe("classifyIpAddress", () => {
  it("allows globally routable IPv4 and IPv6 unicast addresses", () => {
    expect(classifyIpAddress("93.184.216.34")).toMatchObject({
      allowed: true,
      family: 4,
      reasonCode: "PUBLIC_UNICAST",
    });
    expect(classifyIpAddress("2606:4700:4700::1111")).toMatchObject({
      allowed: true,
      family: 6,
      reasonCode: "PUBLIC_UNICAST",
    });
  });

  it("blocks IPv4 loopback, RFC1918 private, CGNAT, metadata, multicast, and reserved ranges", () => {
    const blockedCases = [
      "127.0.0.1",
      "127.255.255.254",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "100.100.100.200",
      "0.0.0.0",
      "224.0.0.1",
      "240.0.0.1",
      "192.0.2.1",
      "198.18.0.1",
    ];

    for (const ip of blockedCases) {
      expect(classifyIpAddress(ip).allowed).toBe(false);
    }
  });

  it("blocks IPv6 loopback, ULA, link-local, metadata, documentation, Teredo, and IPv4-mapped private IPv6", () => {
    const blockedIpv6 = [
      "::1",
      "::",
      "fc00::1",
      "fd00:ec2::254",
      "fe80::1",
      "ff02::1",
      "2001:db8::1",
      "2001::1",
      "2002:c0a8:0101::1",
      "64:ff9b::127.0.0.1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:10.0.0.1",
      "::ffff:169.254.169.254",
      "[::ffff:192.168.1.5]",
      "fe80::1%eth0",
    ];

    for (const ip of blockedIpv6) {
      expect(classifyIpAddress(ip).allowed).toBe(false);
    }
  });

  it("canonicalizes unusual IPv4 forms and rejects credentials/ports/schemes in validateTargetUrl", () => {
    const hexLoopback = validateTargetUrl("http://0x7f000001/admin");
    expect(hexLoopback.hostname).toBe("127.0.0.1");
    expect(classifyIpAddress(hexLoopback.hostname).allowed).toBe(false);

    const decimalLoopback = validateTargetUrl("http://2130706433/");
    expect(decimalLoopback.hostname).toBe("127.0.0.1");
    expect(classifyIpAddress(decimalLoopback.hostname).allowed).toBe(false);

    expect(() => validateTargetUrl("ftp://example.com/file")).toThrow(/HTTP/);
    expect(() => validateTargetUrl("https://user:pass@example.com/")).toThrow(/Credentials/);
    expect(() => validateTargetUrl("https://example.com:8443/")).toThrow(/allowlist/);
  });
});
