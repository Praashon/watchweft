// SPDX-License-Identifier: Apache-2.0
import ipaddr from "ipaddr.js";
import type { SsrfErrorCode } from "./errors.js";

export interface IpClassificationResult {
  allowed: boolean;
  normalizedIp: string;
  family: 4 | 6;
  reasonCode: SsrfErrorCode | "PUBLIC_UNICAST";
}

interface CidrRule {
  cidr: [ipaddr.IPv4 | ipaddr.IPv6, number];
  code: SsrfErrorCode;
}

const IPV4_DENY_RULES: CidrRule[] = [
  { cidr: ipaddr.parseCIDR("0.0.0.0/8"), code: "BLOCKED_RESERVED" },
  { cidr: ipaddr.parseCIDR("10.0.0.0/8"), code: "BLOCKED_PRIVATE_IP" },
  { cidr: ipaddr.parseCIDR("100.64.0.0/10"), code: "BLOCKED_CGNAT" },
  { cidr: ipaddr.parseCIDR("127.0.0.0/8"), code: "BLOCKED_LOOPBACK" },
  { cidr: ipaddr.parseCIDR("169.254.0.0/16"), code: "BLOCKED_LINK_LOCAL_METADATA" },
  { cidr: ipaddr.parseCIDR("172.16.0.0/12"), code: "BLOCKED_PRIVATE_IP" },
  { cidr: ipaddr.parseCIDR("192.0.0.0/24"), code: "BLOCKED_RESERVED" },
  { cidr: ipaddr.parseCIDR("192.0.2.0/24"), code: "BLOCKED_RESERVED" },
  { cidr: ipaddr.parseCIDR("192.88.99.0/24"), code: "BLOCKED_RESERVED" },
  { cidr: ipaddr.parseCIDR("192.168.0.0/16"), code: "BLOCKED_PRIVATE_IP" },
  { cidr: ipaddr.parseCIDR("198.18.0.0/15"), code: "BLOCKED_RESERVED" },
  { cidr: ipaddr.parseCIDR("198.51.100.0/24"), code: "BLOCKED_RESERVED" },
  { cidr: ipaddr.parseCIDR("203.0.113.0/24"), code: "BLOCKED_RESERVED" },
  { cidr: ipaddr.parseCIDR("224.0.0.0/4"), code: "BLOCKED_MULTICAST" },
  { cidr: ipaddr.parseCIDR("240.0.0.0/4"), code: "BLOCKED_RESERVED" },
  { cidr: ipaddr.parseCIDR("255.255.255.255/32"), code: "BLOCKED_RESERVED" },
];

const IPV6_DENY_RULES: CidrRule[] = [
  { cidr: ipaddr.parseCIDR("::/128"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("::1/128"), code: "BLOCKED_LOOPBACK" },
  { cidr: ipaddr.parseCIDR("::/96"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("64:ff9b::/96"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("64:ff9b:1::/48"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("100::/64"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("2001::/32"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("2001:2::/48"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("2001:10::/28"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("2001:20::/28"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("2001:db8::/32"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("2002::/16"), code: "BLOCKED_NON_PUBLIC_IPV6" },
  { cidr: ipaddr.parseCIDR("fc00::/7"), code: "BLOCKED_PRIVATE_IP" },
  { cidr: ipaddr.parseCIDR("fe80::/10"), code: "BLOCKED_LINK_LOCAL_METADATA" },
  { cidr: ipaddr.parseCIDR("ff00::/8"), code: "BLOCKED_MULTICAST" },
];

function mapRangeToErrorCode(range: string, family: 4 | 6): SsrfErrorCode {
  switch (range) {
    case "loopback":
      return "BLOCKED_LOOPBACK";
    case "private":
    case "uniqueLocal":
      return "BLOCKED_PRIVATE_IP";
    case "linkLocal":
      return "BLOCKED_LINK_LOCAL_METADATA";
    case "carrierGradeNat":
      return "BLOCKED_CGNAT";
    case "multicast":
      return "BLOCKED_MULTICAST";
    default:
      return family === 6 ? "BLOCKED_NON_PUBLIC_IPV6" : "BLOCKED_RESERVED";
  }
}

function classifyIpv4(addr: ipaddr.IPv4): IpClassificationResult {
  const normalizedIp = addr.toNormalizedString();
  for (const rule of IPV4_DENY_RULES) {
    if (addr.match(rule.cidr)) {
      return {
        allowed: false,
        normalizedIp,
        family: 4,
        reasonCode: rule.code,
      };
    }
  }

  const range = addr.range();
  if (range !== "unicast") {
    return {
      allowed: false,
      normalizedIp,
      family: 4,
      reasonCode: mapRangeToErrorCode(range, 4),
    };
  }

  return {
    allowed: true,
    normalizedIp,
    family: 4,
    reasonCode: "PUBLIC_UNICAST",
  };
}

function classifyIpv6(addr: ipaddr.IPv6): IpClassificationResult {
  const normalizedIp = addr.toNormalizedString();

  if (addr.isIPv4MappedAddress()) {
    const innerIpv4 = addr.toIPv4Address();
    const innerResult = classifyIpv4(innerIpv4);
    return {
      allowed: innerResult.allowed,
      normalizedIp,
      family: 6,
      reasonCode: innerResult.reasonCode,
    };
  }

  for (const rule of IPV6_DENY_RULES) {
    if (addr.match(rule.cidr)) {
      return {
        allowed: false,
        normalizedIp,
        family: 6,
        reasonCode: rule.code,
      };
    }
  }

  const range = addr.range();
  if (range !== "unicast") {
    return {
      allowed: false,
      normalizedIp,
      family: 6,
      reasonCode: mapRangeToErrorCode(range, 6),
    };
  }

  return {
    allowed: true,
    normalizedIp,
    family: 6,
    reasonCode: "PUBLIC_UNICAST",
  };
}

export function isValidIpLiteral(rawIp: string): boolean {
  const trimmed = rawIp.trim();
  const stripped =
    trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;
  return Boolean(stripped) && !stripped.includes("%") && ipaddr.isValid(stripped);
}

export function classifyIpAddress(rawIp: string): IpClassificationResult {
  const trimmed = rawIp.trim();
  const stripped =
    trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;

  if (!stripped || stripped.includes("%") || !ipaddr.isValid(stripped)) {
    return {
      allowed: false,
      normalizedIp: stripped,
      family: 4,
      reasonCode: "BLOCKED_RESERVED",
    };
  }

  const parsed = ipaddr.parse(stripped);
  if (parsed.kind() === "ipv4") {
    return classifyIpv4(parsed as ipaddr.IPv4);
  }
  return classifyIpv6(parsed as ipaddr.IPv6);
}
