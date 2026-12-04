import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { clockOffsetQuery } from "@/lib/seats";

/** Current time on the server clock, refreshed every second, so countdowns match the server. */
export function useServerNow(): number {
  const { data: offset = 0 } = useQuery(clockOffsetQuery);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return now + offset;
}
