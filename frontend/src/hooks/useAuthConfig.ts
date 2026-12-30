import { useEffect, useState } from "react";
import { api } from "@/services/api";

/** Sign-up rules from the server; the defaults apply until it answers. The server enforces them either way. */
export function useAuthConfig() {
  const [config, setConfig] = useState({ allow_signup: true, password_min_length: 10 });
  useEffect(() => { api.authConfig().then((c) => setConfig((d) => ({ ...d, ...c }))).catch(() => {}); }, []);
  return config;
}
