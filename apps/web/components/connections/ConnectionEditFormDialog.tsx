import { z } from "zod";
import { Form, Input, Button } from "../form";
import { useQueryManagerState } from "../../state/ctx";
import { api } from "../../api";
import Dropdown from "../form/Dropdown";
import { XIcon } from "../../lib/icons";

const schema = z.object({
  dbtype: z.string().min(1, "Required"),
  name: z.string().min(1, "Required"),
  hostname: z.string().min(1, "Required"),
  port: z.string(),
  dbname: z.string().min(1, "Required"),
  username: z.string().min(1, "Required"),
  password: z.string(),
});

interface ServerConnectionData {
  id: number;
  name: string;
  hostname: string;
  port: string | number;
  dbname: string;
  username: string;
  password: string;
  dbtype?: string;
}

interface ConnectionEditFormProps {
  connection: ServerConnectionData;
  onClose: () => void;
}

export default function ConnectionEditFormDialog({
  connection,
  onClose,
}: ConnectionEditFormProps) {
  //const loadConnections = useQueryManagerState((s) => s.loadConnections);

  const submit = async (data: any) => {
    const res: any = await api.put(`/tools/connections/${connection.id}`, data);
    if (!res.success) return;
    //await loadConnections();
    onClose();
  };

  return (
    <div className="flex flex-col gap-4 p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-text">Edit Connection</h2>
        <button
          onClick={onClose}
          className="rounded p-1 text-text-muted hover:bg-surface-hover hover:text-text"
        >
          <XIcon className="h-5 w-5" />
        </button>
      </div>
      <Form
        schema={schema}
        defaultValues={{
          dbtype: (connection as any).dbtype ?? "postgres",
          name: connection.name,
          hostname: connection.hostname,
          port: connection.port,
          dbname: connection.dbname,
          username: connection.username,
          password: connection.password,
        }}
        autoComplete="off"
        onSubmit={submit}
        className="gap-5 flex flex-col"
      >
        <Input name="name" label="Name" autoFocus />
        <Dropdown
          name="dbtype"
          label="Database Type"
          options={[
            { value: "postgres", label: "Postgres" },
            { value: "mysql", label: "MySql" },
          ]}
        />

        <div className="flex gap-3">
          <Input name="hostname" label="Host" className="flex-1" />
          <Input name="port" label="Port ~ 0 for default" />
        </div>

        <Input name="dbname" label="Database" />

        <div className="flex gap-3">
          <Input name="username" label="User" className="flex-1" />
          <Input
            name="password"
            label="Password"
            type="password"
            autoComplete="new-password"
            className="flex-1"
          />
        </div>

        <div className="mt-2 flex justify-end gap-2">
          <Button variant="default" type="submit">
            Save
          </Button>
        </div>
      </Form>
    </div>
  );
}
