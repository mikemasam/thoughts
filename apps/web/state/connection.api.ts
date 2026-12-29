import { api } from "../api";

export async function get_connections() {
  const res: any = await api.get("/tools/connections");
  if (!res.success) return [];
  return res.data.data;
}

export async function get_connection_read_only(id: number): Promise<boolean> {
  const res: any = await api.get(`/tools/connections/${id}/read-only`);
  if (!res.success) throw new Error(res.message);
  return res.data.read_only;
}

export async function set_connection_read_only(
  id: number,
  read_only: boolean,
): Promise<boolean> {
  const res: any = await api.patch(`/tools/connections/${id}/read-only`, {
    read_only,
  });
  if (!res.success) throw new Error(res.message);
  return res.data.read_only;
}
