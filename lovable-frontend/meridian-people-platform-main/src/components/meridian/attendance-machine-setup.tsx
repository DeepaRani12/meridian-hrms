import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { API_BASE_URL, type AttendanceMachineRecord } from "@/lib/api";

function CopyRow({
  label,
  value,
  copied,
  onCopy,
}: {
  label: string;
  value: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border p-3">
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 break-all font-mono text-sm">{value}</p>
      </div>
      <Button type="button" size="sm" variant="outline" onClick={onCopy}>
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

export function AttendanceMachineSetup({
  machine,
}: {
  machine: AttendanceMachineRecord | undefined;
}) {
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  const serverDetails = useMemo(() => {
    try {
      const url = new URL(API_BASE_URL);
      return {
        hostname: url.hostname,
        port: url.port || (url.protocol === "https:" ? "443" : "80"),
      };
    } catch {
      return { hostname: "Backend URL is not configured", port: "Not configured" };
    }
  }, []);

  async function copyValue(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not copy ${label.toLowerCase()}: ${cause.message}`
          : `Could not copy ${label.toLowerCase()}.`,
      );
    }
  }

  const rows = [
    { label: "Server Mode", value: "ADMS" },
    { label: "Enable Domain Name", value: "ON" },
    { label: "Server Address (hostname only)", value: serverDetails.hostname },
    { label: "Server Port", value: serverDetails.port },
    { label: "Receiver path", value: "/iclock/cdata" },
    {
      label: "Registered serial number",
      value: machine?.serialNumber || "Select a registered machine",
    },
  ];

  return (
    <section className="space-y-3 rounded-sm border border-border p-4">
      <div>
        <h3 className="font-semibold">Machine setup instructions</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Configure the terminal to post attendance records to this registered receiver. Only active
          registered serial numbers are accepted.
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">
          {error}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map((row) => (
          <CopyRow
            key={row.label}
            {...row}
            copied={copied === row.label}
            onCopy={() => void copyValue(row.label, row.value)}
          />
        ))}
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
        <li>Register and activate the terminal serial number in this page.</li>
        <li>On the terminal, open its ADMS/Push server settings; menu names vary by firmware.</li>
        <li>Set ADMS mode, enable domain name, enter the copied hostname and port, then save.</li>
        <li>
          Confirm that the serial shown on the terminal exactly matches the registered serial.
        </li>
      </ol>
      <p className="text-xs text-muted-foreground">
        ZAM180 · firmware 4.0.9 · Push Service 3.0.6S. Face/card/PIN only; fingerprint is
        unsupported. Exact wire format and HTTPS support still require real-device confirmation.
      </p>
    </section>
  );
}
