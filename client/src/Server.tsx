import { useState } from "react";
import { Button } from "./ui/button";
import { serverKey } from "./catalog";
export function Server() {
  const [message, set] = useState("");
  const [value, change] = useState("");
  return (
    <main className="page">
      <h1>DollDocument</h1>
      <form
        className="filter stack"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            const u = new URL(value);
            if (
              u.protocol !== "https:" ||
              u.username ||
              u.password ||
              u.pathname !== "/" ||
              u.search ||
              u.hash
            )
              throw Error();
            localStorage.setItem(serverKey, u.origin);
            location.reload();
          } catch {
            set("请输入完整的 HTTPS 站点地址，不含路径。");
          }
        }}
      >
        <label>
          资料库地址
          <input
            type="url"
            autoCapitalize="off"
            placeholder="https://"
            required
            value={value}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        {message && <p role="alert">{message}</p>}
        <Button>连接资料库</Button>
      </form>
    </main>
  );
}
