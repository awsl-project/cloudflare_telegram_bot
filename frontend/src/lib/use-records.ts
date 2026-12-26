import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type Item } from "@/lib/api";

export function useRecords(url: string, version: number, id?: string) {
  const [rows, setRows] = useState<Item[]>();
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<Item>();
  const [detail, setDetail] = useState<Item>();
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  useLayoutEffect(() => {
    if (id) return;
    const n = ++seq.current;
    setError("");
    setRows(undefined);
    setMore(false);
    setLoading(false);
    setSelected(undefined);
    document.querySelector("main")?.scrollTo(0, 0);
    api<Item[]>(url)
      .then((data) => {
        if (n !== seq.current) return;
        setRows(data.slice(0, 50));
        setMore(data.length > 50);
        setSelected(data[0]);
      })
      .catch((e) => {
        if (n === seq.current) setError(e.message);
      });
    return () => {
      seq.current++;
    };
  }, [url, version, id]);
  const active = id || (selected?.state === "pending" ? selected.id : undefined);
  useEffect(() => {
    setDetailError("");
    setDetail(undefined);
    if (!active) return;
    let fresh = true;
    api<Item>("reviews/" + active)
      .then((data) => {
        if (fresh) setDetail(data);
      })
      .catch((e) => {
        if (fresh) setDetailError(e.message);
      });
    return () => {
      fresh = false;
    };
  }, [active, version]);
  async function loadMore() {
    if (!rows || loading) return;
    const n = seq.current;
    setLoading(true);
    try {
      const data = await api<Item[]>(url + "&offset=" + rows.length);
      if (n !== seq.current) return;
      setRows([...rows, ...data.slice(0, 50)]);
      setMore(data.length > 50);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }
  return { rows, selected, setSelected, more, loading, loadMore, detail, detailError, error, active };
}
