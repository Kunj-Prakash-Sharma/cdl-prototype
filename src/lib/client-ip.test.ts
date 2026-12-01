import { describe, expect, it } from "vitest";
import { clientIp } from "./client-ip";

describe("clientIp", () => {
  it("is null without a header", () => {
    expect(clientIp(null, 1)).toBeNull();
    expect(clientIp(" , ", 2)).toBeNull();
  });

  it("takes the last entry behind one proxy (the load balancer)", () => {
    expect(clientIp("1.1.1.1, 203.0.113.5", 1)).toBe("203.0.113.5");
  });

  it("takes the viewer behind CloudFront and the load balancer, not the edge", () => {
    expect(clientIp("203.0.113.5, 130.176.0.1", 2)).toBe("203.0.113.5");
  });

  it("ignores entries the client sent itself", () => {
    expect(clientIp("6.6.6.6, 7.7.7.7, 203.0.113.5, 130.176.0.1", 2)).toBe("203.0.113.5");
  });

  it("falls back to the leftmost entry when fewer proxies were passed", () => {
    expect(clientIp("203.0.113.5", 2)).toBe("203.0.113.5");
  });
});
