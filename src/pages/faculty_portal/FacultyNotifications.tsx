import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  updateDoc 
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { Bell, Check, CheckCircle2, Clock } from 'lucide-react';

export default function FacultyNotifications() {
  const { user } = useAuth();

  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;

    const notifQ = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', user.uid)
    );

    const unsub = onSnapshot(notifQ, (snapshot) => {
      const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      list.sort((a: any, b: any) => {
        const tA = a.createdAt?.seconds || 0;
        const tB = b.createdAt?.seconds || 0;
        return tB - tA;
      });
      setNotifications(list);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching faculty notifications:', err);
      setLoading(false);
    });

    return unsub;
  }, [user]);

  const handleMarkAsRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), {
        isRead: true,
      });
    } catch (err) {
      console.error('Error marking notification read:', err);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#14243A]">
            Faculty Notifications
          </h1>
          <p className="text-xs text-[#667085] mt-1">
            System notifications, registration updates, and course allocation alerts.
          </p>
        </div>

        <span className="rounded-full bg-[#36A89A]/10 px-3 py-1 text-xs font-bold text-[#36A89A] border border-[#36A89A]/20">
          {notifications.filter(n => !n.isRead).length} Unread
        </span>
      </div>

      {/* Roster / Notifications List */}
      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-[#14243A]">
          Loading notifications...
        </div>
      ) : notifications.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white p-12 text-center shadow-xs space-y-3">
          <Bell className="mx-auto h-12 w-12 text-slate-300" />
          <h3 className="font-display text-base font-bold text-[#14243A]">No Notifications</h3>
          <p className="text-xs text-[#667085] max-w-sm mx-auto leading-relaxed">
            You have no notifications at this time. Alerts regarding HOD approvals and course allocations will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((notif) => (
            <div
              key={notif.id}
              className={`rounded-2xl border p-4.5 transition flex items-start justify-between gap-4 ${
                notif.isRead
                  ? 'border-slate-200 bg-white text-[#667085]'
                  : 'border-[#635BDB]/30 bg-white shadow-2xs text-[#14243A] ring-1 ring-[#635BDB]/20'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  notif.isRead ? 'bg-slate-100 text-slate-400' : 'bg-[#635BDB] text-white shadow-2xs'
                }`}>
                  <Bell className="h-4 w-4" />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-sm font-bold">{notif.title}</h3>
                    {!notif.isRead && (
                      <span className="h-2 w-2 rounded-full bg-[#36A89A]" />
                    )}
                  </div>
                  <p className="text-xs leading-relaxed">{notif.message}</p>
                  <p className="text-[10px] text-slate-400 font-mono pt-1">
                    {notif.createdAt?.seconds ? new Date(notif.createdAt.seconds * 1000).toLocaleString() : 'Recent'}
                  </p>
                </div>
              </div>

              {!notif.isRead && (
                <button
                  onClick={() => handleMarkAsRead(notif.id)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-[#14243A] hover:bg-slate-100 transition shrink-0"
                >
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Mark Read</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}

    </div>
  );
}
