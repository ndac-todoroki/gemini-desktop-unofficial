export type NotifType = "success" | "failure" | "info";
export interface AppNotification {
    id: string;
    type: NotifType;
    message: string;
}
