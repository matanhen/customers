import React, { useState, useEffect, Suspense } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { createPageUrl } from './utils/index.ts';
import { base44 } from '@/api/base44Client';
import { 
        Home, TrendingUp, PiggyBank, Target,
        Menu, X, LogOut, Users, UserCog, ChevronRight, ChevronLeft, User, Save, GraduationCap, BookOpen, Trash2, AlertTriangle, Scale, Landmark
      } from 'lucide-react';
import FinancialAdvisor from './components/chat/FinancialAdvisor';
import MobileNav from './components/MobileNav';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function Layout({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const currentPageName = location.pathname.replace('/', '');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [user, setUser] = useState(null);
  const [viewingClient, setViewingClient] = useState(null);
  const [showProfileDialog, setShowProfileDialog] = useState(false);
  const [editName, setEditName] = useState('');
  const [saving, setSaving] = useState(false);
  const [isUnauthorized, setIsUnauthorized] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteConfirmStep, setDeleteConfirmStep] = useState(0); // 0=hidden, 1=first confirm, 2=second confirm
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [logoUrl, setLogoUrl] = useState('');

  useEffect(() => {
    // Always load viewingClient from sessionStorage
    try {
      const clientData = sessionStorage.getItem('viewingClient');
      if (clientData) {
        setViewingClient(JSON.parse(clientData));
      }
    } catch (e) {
      sessionStorage.removeItem('viewingClient');
    }

    // Fetch navbar logo for the top bar via backend function (service role —
    // bypasses RLS so clients, advisors and admins all see the logo)
    base44.functions.invoke('getSiteLogo', {})
      .then(res => { if (res?.data?.navbar_logo_url) setLogoUrl(res.data.navbar_logo_url); })
      .catch(() => {});

    // Check cache first
    try {
      const cachedUser = sessionStorage.getItem('currentUser');
      if (cachedUser) {
        const parsed = JSON.parse(cachedUser);
        // Use cached user if less than 5 minutes old
        if (Date.now() - parsed.timestamp < 5 * 60 * 1000) {
          setUser(parsed.user);
          setEditName(parsed.user.custom_name || parsed.user.full_name || '');
          setIsLoading(false);
          return;
        }
      }
    } catch (e) {
      sessionStorage.removeItem('currentUser');
    }

    loadUser();
  }, []);

  // Make sure the client has a personal code as soon as they are in the app —
  // the code created at registration is copied onto their user record here, so
  // WhatsApp identification works from their very first message.
  useEffect(() => {
    if (!user?.email || user.personal_code) return;
    base44.functions.invoke('ensurePersonalCode', { email: user.email })
      .then(async (res) => {
        if (!res?.data?.personal_code) return;
        const updated = await base44.auth.me();
        setUser(updated);
        sessionStorage.setItem('currentUser', JSON.stringify({ user: updated, timestamp: Date.now() }));
      })
      .catch(() => { /* non-critical */ });
  }, [user?.email, user?.personal_code]);

  // Re-link expense-tracking records that were stored against the client's
  // AllowedUser id (via the WhatsApp bot, before they logged in) to their app
  // User id. Runs once per login; idempotent.
  useEffect(() => {
    if (!user?.email) return;
    base44.functions.invoke('linkPendingClientData', { email: user.email }).catch(() => {});
  }, [user?.email]);

  // Listen for live navbar logo updates from the admin panel
  useEffect(() => {
    const handler = (e) => {
      if (e.detail && typeof e.detail.url === 'string') {
        setLogoUrl(e.detail.url);
      }
    };
    window.addEventListener('navbar-logo-updated', handler);
    return () => window.removeEventListener('navbar-logo-updated', handler);
  }, []);

  const loadUser = async () => {
    try {
      let currentUser = await base44.auth.me();
      
      // Update last login date only once per session
      try {
        const lastUpdate = sessionStorage.getItem('lastLoginUpdate');
        if (!lastUpdate || Date.now() - parseInt(lastUpdate) > 60 * 60 * 1000) {
          const now = new Date().toISOString();
          await base44.entities.User.update(currentUser.id, { last_login_date: now });
          sessionStorage.setItem('lastLoginUpdate', Date.now().toString());

          // Update ClientAdvisorAssignment login dates (visible to all admins/advisors)
          try {
            const assignments = await base44.entities.ClientAdvisorAssignment.filter({ client_email: currentUser.email });
            for (const assignment of assignments) {
              const updateData = { last_login_date: now };
              if (!assignment.first_login_date) updateData.first_login_date = now;
              await base44.entities.ClientAdvisorAssignment.update(assignment.id, updateData);
            }
          } catch (e) { /* non-critical */ }
        }
      } catch (e) { /* non-critical */ }
      
      // If user already has a valid user_type - use immediately (fast path)
      if (currentUser.user_type && ['client', 'advisor', 'admin'].includes(currentUser.user_type)) {
        setUser(currentUser);
        setEditName(currentUser.custom_name || currentUser.full_name || '');
        try {
          sessionStorage.setItem('currentUser', JSON.stringify({ user: currentUser, timestamp: Date.now() }));
        } catch (e) { /* storage full */ }
        setIsLoading(false);

        // Background sync: the registration record decides who may be in the app.
        // No active record (never registered, or deleted) → no access at all.
        try {
          const allowedUsers = (await base44.entities.AllowedUser.filter({ email: currentUser.email }))
            .filter(a => !a.is_deleted);
          if (allowedUsers.length === 0 && currentUser.role !== 'admin') {
            sessionStorage.removeItem('currentUser');
            setIsUnauthorized(true);
            return;
          }
          const allowedUserType = allowedUsers[0]?.user_type;
          if (allowedUserType && allowedUserType !== currentUser.user_type) {
            await base44.entities.User.update(currentUser.id, { user_type: allowedUserType });
            const updated = await base44.auth.me();
            setUser(updated);
            try {
              sessionStorage.setItem('currentUser', JSON.stringify({ user: updated, timestamp: Date.now() }));
            } catch (e) { /* storage full */ }
          }
        } catch (e) { /* non-critical background sync */ }
        return;
      }
      
      // New user - check AllowedUser
      let allowedUsers = [];
      try {
        const allowedResult = await base44.entities.AllowedUser.filter({ email: currentUser.email });
        allowedUsers = (Array.isArray(allowedResult) ? allowedResult : (allowedResult?.items || []))
          .filter(a => !a.is_deleted);
      } catch (e) { /* continue */ }

      if (allowedUsers.length === 0) {
        setIsUnauthorized(true);
        setIsLoading(false);
        return;
      }
      
      // Found in AllowedUser - update user_type
      const allowedUser = allowedUsers[0];
      // Only client / advisor / admin may use the app
      const allowedType = allowedUser.user_type || 'client';
      if (!['client', 'advisor', 'admin'].includes(allowedType)) {
        setIsUnauthorized(true);
        setIsLoading(false);
        return;
      }
      try {
        await base44.entities.User.update(currentUser.id, { 
          user_type: allowedUser.user_type,
          full_name: allowedUser.full_name || currentUser.full_name || '',
          custom_name: allowedUser.full_name || ''
        });
        
        // Update ClientAdvisorAssignment in background
        base44.entities.ClientAdvisorAssignment.filter({ client_email: currentUser.email })
          .then(assignments => {
            assignments.forEach(assignment => {
              if (!assignment.client_id || assignment.client_id === '') {
                base44.entities.ClientAdvisorAssignment.update(assignment.id, {
                  client_id: currentUser.id
                }).catch(() => {});
              }
            });
          }).catch(() => {});
        
        currentUser = await base44.auth.me();
      } catch (updateError) {
        console.log('Failed to update user type', updateError);
      }
      
      setUser(currentUser);
      setEditName(currentUser.custom_name || currentUser.full_name || '');
      try {
        sessionStorage.setItem('currentUser', JSON.stringify({ user: currentUser, timestamp: Date.now() }));
      } catch (e) { /* storage full */ }
      setIsLoading(false);
    } catch (e) {
      console.log('Error loading user', e);
      setIsLoading(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!editName.trim()) return;
    setSaving(true);
    try {
      // Update user entity in database
      await base44.entities.User.update(user.id, { full_name: editName, custom_name: editName });
      const updatedUser = { ...user, full_name: editName, custom_name: editName };
      setUser(updatedUser);
      sessionStorage.setItem('currentUser', JSON.stringify({ user: updatedUser, timestamp: Date.now() }));
      setShowProfileDialog(false);
    } catch (e) {
      console.error('Failed to update profile', e);
    }
    setSaving(false);
  };

  const handleLogout = () => {
    sessionStorage.removeItem('viewingClient');
    sessionStorage.removeItem('currentUser');
    sessionStorage.removeItem('lastLoginUpdate');
    base44.auth.logout();
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmStep < 2) {
      setDeleteConfirmStep(s => s + 1);
      return;
    }
    setDeletingAccount(true);
    try {
      // Server-side deletion preserves the client's data (re-linked to their
      // registration record) before the account record is removed.
      await base44.functions.invoke('deleteUser', { email: user.email, user_id: user.id });
      sessionStorage.clear();
      base44.auth.logout();
    } catch (e) {
      console.error('Failed to delete account', e);
      setDeletingAccount(false);
      setDeleteConfirmStep(0);
    }
  };

  const exitClientView = () => {
    sessionStorage.removeItem('viewingClient');
    setViewingClient(null);
    window.location.href = createPageUrl('AdvisorDashboard');
  };

  const goBack = () => {
    navigate(-1);
  };

  const isAdvisor = user?.user_type === 'advisor';
  const isAdmin = user?.user_type === 'admin';

  const getUserRoleLabel = () => {
    if (isAdmin) return 'מנהל';
    if (isAdvisor) return 'יועץ';
    return 'לקוח';
  };

  const menuItems = [
    { name: 'דף הבית', page: 'Home', icon: Home },
    { name: 'התנהלות כלכלית', page: 'FinancialManagement', icon: PiggyBank },
    { name: 'מאזן', page: 'Balance', icon: Scale },
    { name: 'פנסיוני', page: 'Pension', icon: Landmark },
    { name: 'השקעות', page: 'Investments', icon: TrendingUp },
    { name: <span className="whitespace-nowrap">תכנון חופש<br/>כלכלי</span>, page: 'FinancialFreedom', icon: Target },
    { name: 'חוברת עבודה', page: 'Workbook', icon: BookOpen },
    { name: 'האקדמיה', externalUrl: 'https://academy.matanhen.com', icon: GraduationCap },
  ];

  const ADVISOR_ONLY_EMAILS = ['nivdavid7@gmail.com', 'idanhen@gmail.com'];
  const isAdvisorOnlyUser = user?.email && ADVISOR_ONLY_EMAILS.includes(user.email.toLowerCase());

  if (isAdvisor || isAdmin) {
    menuItems.push({ name: 'דשבורד יועץ', page: 'AdvisorDashboard', icon: Users });
  }

  if (isAdmin && !isAdvisorOnlyUser) {
    menuItems.push({ name: 'ניהול מערכת', page: 'AdminDashboard', icon: UserCog });
  }

  // Show loading screen
  if (isLoading) {
    return (
      <div dir="rtl" className="min-h-screen bg-[#fcf8ee] flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-[#105330] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-[#105330] font-semibold">טוען...</p>
        </div>
      </div>
    );
  }

  // Show unauthorized screen if user is not registered
  if (isUnauthorized) {
    return (
      <div dir="rtl" className="min-h-screen bg-[#fcf8ee] flex items-center justify-center p-4">
        <div className="max-w-md w-full">
          <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl overflow-hidden border-2 border-red-200 dark:border-red-900">
            <div className="h-2 bg-gradient-to-r from-red-500 to-orange-500" />
            <div className="p-10 text-center">
              <div className="w-20 h-20 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-6">
                <X className="w-10 h-10 text-red-600" />
              </div>
              <h1 className="text-3xl font-bold text-slate-800 dark:text-slate-100 mb-3">הכניסה ללקוחות בלבד</h1>
              <p className="text-slate-600 mb-8 leading-relaxed">
                אתה לא רשום במערכת. רק לקוחות רשומים יכולים להיכנס לאפליקציה.
                <br />
                אנא פנה למנהל המערכת להוספתך כלקוח.
              </p>
              <Button
                onClick={async () => {
                  await base44.auth.logout();
                  window.location.reload();
                }}
                className="bg-gradient-to-r from-[#105330] to-[#1a7a4a] hover:from-[#0d4027] hover:to-[#105330] shadow-lg px-8 py-6 text-lg rounded-xl"
              >
                <LogOut className="w-5 h-5 ml-2" />
                יציאה
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" className="min-h-screen bg-[#fcf8ee] dark:bg-slate-950">
      <style>{`
        :root {
          --primary: #105330;
          --primary-light: #1a7a4a;
          --accent: #c8a863;
          --accent-light: #d4b87a;
        }
        
        * {
          scrollbar-width: thin;
          scrollbar-color: #105330 transparent;
        }
        
        *::-webkit-scrollbar {
          width: 6px;
        }
        
        *::-webkit-scrollbar-track {
          background: transparent;
        }
        
        *::-webkit-scrollbar-thumb {
          background-color: #105330;
          border-radius: 20px;
        }
      `}</style>

      {/* Top Navigation Bar */}
      <header className="fixed top-0 left-0 right-0 z-50 pt-safe bg-gradient-to-r from-[#105330] via-[#0d4027] to-[#105330] shadow-2xl">
        <div className="max-w-7xl mx-auto">
          {/* Main Nav Row */}
          <div className="flex items-center justify-between px-4 lg:px-8 py-4">
            {/* Logo / Back Button (mobile) */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Back button: mobile only, shown when not at root */}
              {location.pathname !== '/' && location.pathname !== '/Home' && (
                <button
                  onClick={goBack}
                  className="lg:hidden p-2 text-white hover:bg-white/10 rounded-xl"
                  aria-label="חזרה"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              )}
              {logoUrl ? (
                <img src={logoUrl} alt="לוגו" className="h-10 lg:h-12 w-auto object-contain shrink-0 max-w-none" />
              ) : (
                <h1 className="text-xl lg:text-2xl font-bold text-white">
                  צעירים מתעשרים
                </h1>
              )}
              {/* Academy Button - Mobile */}
              <a
                href="https://academy.matanhen.com"
                target="_blank"
                rel="noopener noreferrer"
                className="lg:hidden flex items-center gap-2 px-3 py-2 rounded-xl transition-all duration-300 font-medium bg-[#1f9d47] text-white shadow-lg hover:bg-[#1a8a3f]"
              >
                <GraduationCap className="w-4 h-4" />
                <span className="text-sm">האקדמיה</span>
              </a>
            </div>

            {/* Desktop Navigation */}
            <nav className="hidden lg:flex items-center gap-1">
              {menuItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentPageName === item.page;

                if (item.externalUrl) {
                  return (
                    <a
                      key={item.name}
                      href={item.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl transition-all duration-300 font-medium bg-[#1f9d47] text-white shadow-lg hover:bg-[#1a8a3f]"
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.name}</span>
                    </a>
                  );
                }

                return (
                  <Link
                    key={item.page}
                    to={createPageUrl(item.page)}
                    className={`
                      flex items-center gap-1.5 px-3 py-2 rounded-xl transition-all duration-300 font-medium text-sm
                      ${isActive 
                        ? 'bg-[#c8a863] text-[#105330] shadow-lg' 
                        : 'text-white/80 hover:bg-white/10 hover:text-white'}
                    `}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.name}</span>
                  </Link>
                );
              })}
            </nav>

            {/* User Info & Actions */}
            <div className="flex items-center gap-4">
              {user && (
                <Dialog open={showProfileDialog} onOpenChange={setShowProfileDialog}>
                  <DialogTrigger asChild>
                    <button className="hidden lg:flex items-center gap-3 px-4 py-2 bg-white/10 rounded-xl hover:bg-white/20 transition-colors cursor-pointer">
                      <div className="p-2 rounded-lg bg-[#c8a863]">
                        <User className="w-4 h-4 text-[#105330]" />
                      </div>
                      <div className="text-right">
                        <p className="text-white font-semibold text-sm">{user.custom_name || user.full_name || user.email}</p>
                        <p className="text-[#c8a863] text-xs font-medium">{getUserRoleLabel()}</p>
                      </div>
                    </button>
                  </DialogTrigger>
                  <DialogContent dir="rtl">
                    <DialogHeader>
                      <DialogTitle>עריכת פרטים אישיים</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                      <div className="space-y-2">
                        <Label>שם מלא</Label>
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="הזן שם מלא"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>אימייל</Label>
                        <Input value={user.email} disabled className="bg-gray-100" />
                      </div>
                      <div className="space-y-2">
                        <Label>תפקיד</Label>
                        <Input value={getUserRoleLabel()} disabled className="bg-gray-100" />
                      </div>
                      <Button 
                        onClick={handleSaveProfile} 
                        disabled={saving}
                        className="w-full bg-[#105330] hover:bg-[#0d4027]"
                      >
                        <Save className="w-4 h-4 ml-2" />
                        {saving ? 'שומר...' : 'שמור שינויים'}
                      </Button>

                      <div className="border-t border-red-100 pt-4 mt-2">
                        {deleteConfirmStep === 0 && (
                          <button
                            onClick={() => setDeleteConfirmStep(1)}
                            className="w-full text-red-500 text-sm flex items-center justify-center gap-2 py-2 hover:text-red-700 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                            מחיקת חשבון
                          </button>
                        )}
                        {deleteConfirmStep === 1 && (
                          <div className="bg-red-50 rounded-xl p-3 text-center space-y-2">
                            <div className="flex items-center justify-center gap-2 text-red-600 font-semibold text-sm">
                              <AlertTriangle className="w-4 h-4" />
                              האם אתה בטוח שרוצה למחוק את החשבון?
                            </div>
                            <div className="flex gap-2">
                              <button onClick={() => setDeleteConfirmStep(0)} className="flex-1 py-2 rounded-lg border border-slate-200 text-slate-600 text-sm">ביטול</button>
                              <button onClick={handleDeleteAccount} className="flex-1 py-2 rounded-lg bg-red-500 text-white text-sm font-semibold">כן, המשך</button>
                            </div>
                          </div>
                        )}
                        {deleteConfirmStep === 2 && (
                          <div className="bg-red-100 rounded-xl p-3 text-center space-y-2">
                            <div className="text-red-700 font-bold text-sm">⚠️ פעולה בלתי הפיכה! כל הנתונים יימחקו לצמיתות.</div>
                            <div className="flex gap-2">
                              <button onClick={() => setDeleteConfirmStep(0)} className="flex-1 py-2 rounded-lg border border-slate-200 text-slate-600 text-sm">ביטול</button>
                              <button onClick={handleDeleteAccount} disabled={deletingAccount} className="flex-1 py-2 rounded-lg bg-red-700 text-white text-sm font-bold">
                                {deletingAccount ? 'מוחק...' : 'מחק לצמיתות'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={handleLogout}
                aria-label="יציאה"
                className="hidden lg:inline-flex text-white/80 hover:text-white hover:bg-red-500/20 rounded-xl"
              >
                <LogOut className="w-4 h-4 lg:ml-2" />
                <span className="hidden lg:inline">יציאה</span>
              </Button>
              
              {/* Mobile Menu Toggle */}
              <button 
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                aria-label="תפריט"
                className="lg:hidden p-2.5 text-white hover:bg-white/10 rounded-xl min-w-[44px] min-h-[44px] flex items-center justify-center"
              >
                {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
              </button>
            </div>
          </div>

          {/* Client View Banner */}
          {viewingClient && (
            <div className="px-4 lg:px-8 py-2.5 bg-[#c8a863] flex items-center justify-between border-t border-[#b8943d]">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-[#105330] animate-pulse" />
                <span className="text-[#105330] font-bold text-sm">
                  👁️ צופה בלקוח: {viewingClient.full_name}
                </span>
                {viewingClient.email && (
                  <span className="text-[#105330]/70 text-xs hidden sm:inline">({viewingClient.email})</span>
                )}
              </div>
              <Button 
                variant="ghost" 
                size="sm" 
                onClick={exitClientView}
                className="text-[#105330] hover:bg-[#105330]/10 rounded-lg text-sm font-semibold"
              >
                <ChevronRight className="w-4 h-4 ml-1" />
                חזרה לדשבורד
              </Button>
            </div>
          )}
        </div>

        {/* Mobile Menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-[#0d4027] border-t border-white/10">
            <div className="px-4 py-4 grid grid-cols-2 gap-2">
              {/* Mobile User Info */}
              {user && (
                <button
                  type="button"
                  onClick={() => { setMobileMenuOpen(false); setShowProfileDialog(true); }}
                  className="flex items-center gap-3 px-4 py-3 bg-white/10 rounded-xl mb-4 col-span-2 text-right hover:bg-white/20 transition-colors cursor-pointer"
                >
                  <div className="p-2 rounded-lg bg-[#c8a863]">
                    <User className="w-4 h-4 text-[#105330]" />
                  </div>
                  <div>
                    <p className="text-white font-semibold text-sm">{user.custom_name || user.full_name || user.email}</p>
                    <p className="text-[#c8a863] text-xs font-medium">{getUserRoleLabel()}</p>
                  </div>
                </button>
              )}
              
              {menuItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentPageName === item.page;

                if (item.externalUrl) {
                  return (
                    <a
                      key={item.name}
                      href={item.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl transition-all bg-[#1f9d47] text-white shadow-lg hover:bg-[#1a8a3f] text-sm"
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <span className="font-medium line-clamp-2 leading-tight">{item.name}</span>
                    </a>
                  );
                }

                return (
                  <Link
                    key={item.page}
                    to={createPageUrl(item.page)}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`
                      flex items-center gap-2 px-3 py-2.5 rounded-xl transition-all text-sm
                      ${isActive 
                        ? 'bg-[#c8a863] text-[#105330]' 
                        : 'text-white/80 hover:bg-white/10'}
                    `}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="font-medium line-clamp-2 leading-tight">{item.name}</span>
                  </Link>
                );
              })}
            </div>
            <div className="px-4 pb-4">
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-red-500/20 text-red-200 hover:bg-red-500/30 transition-colors font-semibold text-sm"
              >
                <LogOut className="w-4 h-4" />
                התנתק וצא
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className={`${viewingClient ? 'pt-[calc(9rem+env(safe-area-inset-top))]' : 'pt-[calc(5rem+env(safe-area-inset-top))]'} min-h-screen pb-16 lg:pb-0`}>
        <div className="p-4 lg:p-8 max-w-7xl mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              transition={{ duration: 0.18 }}
            >
              <Suspense fallback={<div className="flex items-center justify-center py-20"><div className="w-8 h-8 border-4 border-[#105330] border-t-transparent rounded-full animate-spin" /></div>}>
                {children || <Outlet />}
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Mobile Bottom Nav */}
      <MobileNav />

      {/* Floating AI Financial Advisor */}
      <FinancialAdvisor />
    </div>
  );

}