import { useState, useEffect } from 'react';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  updateDoc, 
  deleteDoc, 
  writeBatch 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { 
  Bell, 
  Check, 
  Trash2, 
  Loader2, 
  CheckCircle2, 
  AlertCircle,
  Inbox
} from 'lucide-react';

export default function NotificationsPage() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');

  useEffect(() => {
    if (!user) return;
    setLoading(true);

    const q = query(collection(db, 'notifications'), where('recipientUid', '==', user.uid));

    const unsub = onSnapshot(q, (snapshot) => {
      const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      (items as any[]).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setNotifications(items);
      setLoading(false);
    }, (err) => {
      console.error('Error loading notifications:', err);
      setLoading(false);
    });

    return unsub;
  }, [user]);

  const handleMarkAsRead = async (notifId: string) => {
    try {
      await updateDoc(doc(db, 'notifications', notifId), { isRead: true });
    } catch (err) {
      console.error('Error marking as read:', err);
    }
  };

  const handleMarkAllAsRead = async () => {
    const unread = notifications.filter(n => !n.isRead);
    if (unread.length === 0) return;

    try {
      const batch = writeBatch(db);
      unread.forEach(n => {
        batch.update(doc(db, 'notifications', n.id), { isRead: true });
      });
      await batch.commit();
    } catch (err) {
      console.error('Error marking all as read:', err);
    }
  };

  const handleDeleteNotification = async (notifId: string) => {
    try {
      await deleteDoc(doc(db, 'notifications', notifId));
    } catch (err) {
      console.error('Error deleting notification:', err);
    }
  };

  const filteredNotifs = notifications.filter(n => filter === 'ALL' || !n.isRead);

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            System Notifications & Alerts
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            Real-time administrative alerts, faculty approval events, and nominal roll logs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {notifications.some(n => !n.isRead) && (
            <button
              onClick={handleMarkAllAsRead}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-[#14243A] hover:bg-slate-50 transition"
            >
              <Check className="h-4 w-4 text-[#36A89A]" />
              <span>Mark All as Read</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
        <button
          onClick={() => setFilter('ALL')}
          className={`rounded-xl px-4 py-1.5 text-xs font-bold transition ${
            filter === 'ALL'
              ? 'bg-[#14243A] text-white shadow-xs'
              : 'bg-white border border-slate-200 text-[#667085] hover:bg-slate-50'
          }`}
        >
          All Notifications ({notifications.length})
        </button>

        <button
          onClick={() => setFilter('UNREAD')}
          className={`rounded-xl px-4 py-1.5 text-xs font-bold transition ${
            filter === 'UNREAD'
              ? 'bg-[#14243A] text-white shadow-xs'
              : 'bg-white border border-slate-200 text-[#667085] hover:bg-slate-50'
          }`}
        >
          Unread ({notifications.filter(n => !n.isRead).length})
        </button>
      </div>

      {/* Notifications List */}
      {loading ? (
        <div className="py-16 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#635BDB]" />
          <p className="mt-2 text-xs font-bold text-[#14243A]">Loading alerts...</p>
        </div>
      ) : filteredNotifs.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
          <Inbox className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="mt-3 font-display text-base font-bold text-[#14243A]">No Notifications</h3>
          <p className="mt-1 text-xs text-[#667085]">
            You have no {filter === 'UNREAD' ? 'unread' : ''} administrative alerts.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotifs.map((n) => (
            <div
              key={n.id}
              className={`p-4 rounded-2xl border transition flex items-start justify-between gap-4 ${
                !n.isRead
                  ? 'border-[#635BDB]/40 bg-white ring-1 ring-[#635BDB]/20 shadow-2xs'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  !n.isRead ? 'bg-[#635BDB] text-white' : 'bg-slate-100 text-slate-400'
                }`}>
                  <Bell className="h-4 w-4" />
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-display text-xs font-extrabold text-[#14243A]">{n.title}</h4>
                    {!n.isRead && (
                      <span className="rounded-full bg-[#635BDB] px-2 py-0.2 text-[9px] font-bold text-white">
                        NEW
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#667085] leading-relaxed">{n.message}</p>
                  <p className="mt-1.5 text-[10px] text-slate-400 font-mono">
                    {n.createdAt?.seconds ? new Date(n.createdAt.seconds * 1000).toLocaleString() : 'Just now'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {!n.isRead && (
                  <button
                    onClick={() => handleMarkAsRead(n.id)}
                    className="p-1.5 rounded-lg border border-slate-200 text-[#36A89A] hover:bg-slate-50"
                    title="Mark as Read"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                )}
                <button
                  onClick={() => handleDeleteNotification(n.id)}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:bg-red-50"
                  title="Delete"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

    </div>
  );
}
