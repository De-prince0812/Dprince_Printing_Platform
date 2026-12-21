// Shape of one notification as the server sends it.
export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  link: string | null; // a page on this site, or null
};