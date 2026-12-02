export type UpdateState = "idle" | "pending" | "installed" | "failed";

export interface UpdateResult {
  state: "pending";
  version?: string;
}

export interface UpdateStatus {
  state: UpdateState;
  /** Last lines of install.log written by the host-side install script. */
  log: string;
}
