import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { attendanceMachineApi, type RawPunchEventRecord } from "@/lib/api";

const errorMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : "The attendance machine request failed.";

function verificationLabel(event: RawPunchEventRecord) {
  return `${event.verifyType}${event.lowConfidence ? " · lower confidence" : ""}`;
}

export function AttendanceMachineActivity({ machineId }: { machineId: string }) {
  const [recentPunches, setRecentPunches] = useState<RawPunchEventRecord[]>([]);
  const [reviewPunches, setReviewPunches] = useState<RawPunchEventRecord[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(true);
  const [loadingReview, setLoadingReview] = useState(true);
  const [eventBusy, setEventBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadPunches = useCallback(async () => {
    if (!machineId) {
      setRecentPunches([]);
      setLoadingRecent(false);
      return;
    }
    setLoadingRecent(true);
    try {
      setRecentPunches((await attendanceMachineApi.punches(machineId)).items);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoadingRecent(false);
    }
  }, [machineId]);

  const loadReview = useCallback(async () => {
    setLoadingReview(true);
    try {
      setReviewPunches((await attendanceMachineApi.review()).items);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoadingReview(false);
    }
  }, []);

  useEffect(() => {
    void loadPunches();
  }, [loadPunches]);
  useEffect(() => {
    void loadReview();
  }, [loadReview]);

  async function reviewAction(eventId: string, action: "retry" | "dismiss") {
    setEventBusy(eventId);
    setError("");
    setNotice("");
    try {
      if (action === "retry") {
        const result = await attendanceMachineApi.retryPunch(eventId);
        setNotice(
          result.status === "processed"
            ? "Punch processed successfully."
            : `Punch retry result: ${result.status}.`,
        );
      } else {
        await attendanceMachineApi.dismissPunch(eventId);
        setNotice("Punch dismissed from review.");
      }
      await Promise.all([loadPunches(), loadReview()]);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setEventBusy("");
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-sm bg-meridian-red/10 p-3 text-sm text-meridian-red">
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-sm bg-meridian-green/10 p-3 text-sm text-meridian-green"
        >
          {notice}
        </p>
      )}
      <section className="space-y-3 rounded-sm border border-border p-4">
        <div>
          <h3 className="font-semibold">Recent machine punches</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Raw device events are retained separately from attendance. Raw lines and biometric
            templates are not shown.
          </p>
        </div>
        {loadingRecent ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading recent punches…
          </p>
        ) : !machineId ? (
          <p className="text-sm text-muted-foreground">
            Select a registered machine to view its recent punches.
          </p>
        ) : recentPunches.length === 0 ? (
          <p className="text-sm text-muted-foreground">No punches received from this machine.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="meridian-table min-w-[760px]">
              <thead>
                <tr>
                  <th>DEVICE TIME</th>
                  <th>DEVICE USER</th>
                  <th>VERIFICATION</th>
                  <th>STATUS</th>
                  <th>FLAGS / REASON</th>
                </tr>
              </thead>
              <tbody>
                {recentPunches.map((event) => (
                  <tr key={event._id}>
                    <td>{new Date(event.deviceTime).toLocaleString()}</td>
                    <td>{event.deviceUserId}</td>
                    <td className="capitalize">{verificationLabel(event)}</td>
                    <td>{event.status}</td>
                    <td>
                      {event.clockDrift ? "Clock drift over 5 minutes. " : ""}
                      {event.reason || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="space-y-3 rounded-sm border border-border p-4">
        <div>
          <h3 className="font-semibold">Punch review</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Unmapped or inapplicable punches need an HR/Admin decision. Retry after correcting the
            mapping or dismiss to close review.
          </p>
        </div>
        {loadingReview ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading punch review…
          </p>
        ) : reviewPunches.length === 0 ? (
          <p className="text-sm text-muted-foreground">No punches need review.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="meridian-table min-w-[880px]">
              <thead>
                <tr>
                  <th>DEVICE TIME</th>
                  <th>MACHINE</th>
                  <th>DEVICE USER</th>
                  <th>VERIFICATION</th>
                  <th>REASON</th>
                  <th>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {reviewPunches.map((event) => {
                  const machineName =
                    typeof event.machine === "string" ? event.serialNumber : event.machine.name;
                  return (
                    <tr key={event._id}>
                      <td>{new Date(event.deviceTime).toLocaleString()}</td>
                      <td>{machineName}</td>
                      <td>{event.deviceUserId}</td>
                      <td className="capitalize">
                        {verificationLabel(event)}
                        {event.clockDrift ? " · clock drift" : ""}
                      </td>
                      <td>{event.reason || "Review required."}</td>
                      <td>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={Boolean(eventBusy)}
                            onClick={() => void reviewAction(event._id, "retry")}
                          >
                            {eventBusy === event._id ? "Working…" : "Retry"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={Boolean(eventBusy)}
                            onClick={() => void reviewAction(event._id, "dismiss")}
                          >
                            Dismiss
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
