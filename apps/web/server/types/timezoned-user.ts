/** The user a module reads or writes for; their timezone decides which local day an instant is on. */
export interface TimezonedUser {
  id: string;
  timezone: string;
}
