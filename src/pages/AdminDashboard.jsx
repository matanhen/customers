import React, { useState, useEffect, useRef } from 'react';
import { createPageUrl } from '../utils';
import { base44 } from '@/api/base44Client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { 
  Users, UserCog, Link2, Search, Check, X, 
  Shield, User, Briefcase, Unlink, Pencil, Eye, Trash2,
  Key, Save, Loader2, MessageCircle
} from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { format } from 'date-fns';
import LogoUploader from '@/components/admin/LogoUploader';
import NavbarLogoUploader from '@/components/admin/NavbarLogoUploader';
import MacroRatesEditor from '@/components/admin/MacroRatesEditor';
import PhoneBulkUpdate from '@/components/admin/PhoneBulkUpdate';
import ConversationHistory from '@/components/admin/ConversationHistory';
import CopyPersonalLinkButton from '@/components/admin/CopyPersonalLinkButton';
import DataBackupPanel from '@/components/admin/DataBackupPanel';
import { buildAdvisorGroups } from '@/lib/advisorGrouping';

export default function AdminDashboard() {
  const [user, setUser] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAssignDialog, setShowAssignDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showAddClientDialog, setShowAddClientDialog] = useState(false);
  const [selectedClient, setSelectedClient] = useState(null);
  const [selectedAdvisor, setSelectedAdvisor] = useState('');
  const [editUser, setEditUser] = useState(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [newClientName, setNewClientName] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newUserType, setNewUserType] = useState('client');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [userFilter, setUserFilter] = useState('all'); // all, clients, advisors, admins, unassigned
  const [advisorFilter, setAdvisorFilter] = useState('all'); // 'all' | advisor group key | 'unassigned'
  const [selectedClients, setSelectedClients] = useState(new Set());
  const [showBulkAssignDialog, setShowBulkAssignDialog] = useState(false);
  const [bulkAdvisor, setBulkAdvisor] = useState('');
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const [showBulkDeleteDialog, setShowBulkDeleteDialog] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [whatsappBotPhone, setWhatsappBotPhone] = useState('');
  const [whatsappActivationCode, setWhatsappActivationCode] = useState('');
  const [whatsappPhoneInput, setWhatsappPhoneInput] = useState('');
  const [generatingCodes, setGeneratingCodes] = useState(false);
  const [codesResult, setCodesResult] = useState(null);
  const [generatingLinkFor, setGeneratingLinkFor] = useState(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    loadUser();
    // Load both the bot phone and activation code
    Promise.all([
      base44.entities.SiteSettings.filter({ key: 'whatsapp_bot_phone' }),
      base44.entities.SiteSettings.filter({ key: 'whatsapp_activation_code' }),
    ])
      .then(([phoneRes, codeRes]) => {
        const cachedPhone = phoneRes[0]?.value;
        const cachedCode = codeRes[0]?.value;
        if (cachedPhone) {
          setWhatsappBotPhone(cachedPhone);
          setWhatsappPhoneInput(cachedPhone);
        }
        if (cachedCode) {
          setWhatsappActivationCode(cachedCode);
        }
        // If either is missing, auto-detect from the WhatsApp agent
        if (!cachedPhone || !cachedCode) {
          base44.functions.invoke('getWhatsappBotPhone', {})
            .then(r => {
              if (r?.data?.phone) {
                setWhatsappBotPhone(r.data.phone);
                setWhatsappPhoneInput(r.data.phone);
              }
              if (r?.data?.activation_code) {
                setWhatsappActivationCode(r.data.activation_code);
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  const loadUser = async () => {
    try {
      const currentUser = await base44.auth.me();
      setUser(currentUser);
    } catch (e) {
      console.log('User not logged in');
    }
  };

  const { data: allUsers = [], isLoading: loadingUsers } = useQuery({
    queryKey: ['allUsers'],
    queryFn: () => base44.entities.User.list('-created_date', 1000),
    enabled: !!user,
  });

  // Get allowed users that haven't logged in yet
  const { data: allowedUsers = [], isLoading: loadingAllowed } = useQuery({
    queryKey: ['allowedUsers'],
    queryFn: () => base44.entities.AllowedUser.list('-created_date', 1000),
    enabled: !!user,
  });

  // Sync User entities with AllowedUsers and remove duplicates — runs only once per session
  const syncDoneRef = useRef(false);
  useEffect(() => {
    if (!user || (user.user_type !== 'admin' && user.role !== 'admin')) return;
    if (loadingUsers || loadingAllowed || syncDoneRef.current) return;
    syncDoneRef.current = true;

    const syncUsers = async () => {
      // Merge duplicate AllowedUser records (same email) into one
      const allowedSeen = new Set();
      let hasAllowedDuplicates = false;
      for (const au of allowedUsers) {
        const key = (au.email || '').toLowerCase().trim();
        if (!key) continue;
        if (allowedSeen.has(key)) { hasAllowedDuplicates = true; break; }
        allowedSeen.add(key);
      }
      if (hasAllowedDuplicates) {
        try {
          await base44.functions.invoke('dedupeAllowedUsers', {});
          queryClient.invalidateQueries({ queryKey: ['allowedUsers'] });
          return;
        } catch (e) {
          console.log('Failed to dedupe allowed users', e);
        }
      }

      // Check for duplicate users by email
      const emailMap = new Map();
      let hasDuplicates = false;
      
      for (const u of allUsers) {
        const key = (u.email || '').toLowerCase().trim();
        if (emailMap.has(key)) {
          hasDuplicates = true;
          break;
        }
        emailMap.set(key, u);
      }

      // Merge duplicates via backend function (transfers data, then deletes)
      if (hasDuplicates) {
        try {
          await base44.functions.invoke('mergeDuplicateUsers', {});
          queryClient.invalidateQueries({ queryKey: ['allUsers'] });
          return;
        } catch (e) {
          console.log('Failed to merge duplicates', e);
        }
      }

      // Create User entities for AllowedUsers that don't have one yet
      if (allowedUsers.length > 0) {
        const userEmails = new Set(allUsers.map(u => (u.email || '').toLowerCase().trim()));
        const seenMissing = new Set();
        const missingUsers = allowedUsers.filter(au => {
          if (au.is_deleted) return false;
          const key = (au.email || '').toLowerCase().trim();
          if (!key || userEmails.has(key) || seenMissing.has(key)) return false;
          seenMissing.add(key);
          return true;
        });

        // Generate unique personal codes for new users
      const existingCodes = new Set(allUsers.map(u => (u.personal_code || '').toUpperCase()));
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

      for (const allowedUser of missingUsers) {
          try {
            // Prefer the personal code created at registration
            let code = (allowedUser.personal_code || '').toUpperCase();
            if (!code || existingCodes.has(code)) {
              do {
                code = '';
                for (let i = 0; i < 4; i++) {
                  code += letters[Math.floor(Math.random() * letters.length)];
                }
              } while (existingCodes.has(code));
            }
            existingCodes.add(code);

            await base44.entities.User.create({
              email: allowedUser.email,
              full_name: allowedUser.full_name,
              custom_name: allowedUser.full_name,
              user_type: allowedUser.user_type,
              advisor_id: 0,
              phone: allowedUser.phone || '',
              last_login_date: new Date().toISOString(),
              personal_code: code
            });
          } catch (e) {
            console.log('Failed to create user', e);
          }
        }

        if (missingUsers.length > 0) {
          queryClient.invalidateQueries({ queryKey: ['allUsers'] });
          // Generate codes for any users that still don't have one
          try { await base44.functions.invoke('generatePersonalCodes', {}); } catch (e) { /* non-critical */ }
        }
      }
    };

    syncUsers();
  }, [user, loadingUsers, loadingAllowed]);

  const isLoading = loadingUsers || loadingAllowed;

  // Get all assignments
  const { data: assignments = [] } = useQuery({
    queryKey: ['allAssignments'],
    queryFn: () => base44.entities.ClientAdvisorAssignment.list('-created_date', 1000),
    enabled: !!user,
  });

  const updateUserMutation = useMutation({
    mutationFn: ({ userId, data }) => base44.entities.User.update(userId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['allUsers'] });
    },
  });

  const createAssignmentMutation = useMutation({
    mutationFn: (data) => base44.entities.ClientAdvisorAssignment.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['allAssignments'] });
      queryClient.invalidateQueries({ queryKey: ['advisorAssignments'] });
    },
  });

  const deleteAssignmentMutation = useMutation({
    mutationFn: (assignmentId) => base44.entities.ClientAdvisorAssignment.delete(assignmentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['allAssignments'] });
      queryClient.invalidateQueries({ queryKey: ['advisorAssignments'] });
    },
  });

  const handleDeleteUser = async (u) => {
    if (!confirm(`האם למחוק את ${u.custom_name || u.full_name || u.email}?`)) return;

    try {
      // Deletion runs on the server — the platform does not allow the app itself
      // to remove another user's account record, only server-side logic can
      const res = await base44.functions.invoke('deleteUser', {
        email: u.email || '',
        user_id: u.id || '',
      });
      const data = res?.data || {};
      if (data.success === false) {
        alert(`שגיאה במחיקת המשתמש: ${data.errors?.[0] || 'שגיאה לא ידועה'}`);
        return;
      }

      // Refresh immediately — the row must be gone as soon as the delete returns
      await queryClient.refetchQueries({ queryKey: ['allUsers'] });
      await queryClient.refetchQueries({ queryKey: ['allowedUsers'] });
      await queryClient.refetchQueries({ queryKey: ['allAssignments'] });
      await queryClient.refetchQueries({ queryKey: ['advisorAssignments'] });
    } catch (e) {
      console.error('Error deleting user:', e);
      alert('שגיאה במחיקת המשתמש');
    }
  };

  const [addClientMsg, setAddClientMsg] = useState('');

  const createClientMutation = useMutation({
    mutationFn: async (data) => {
      const res = await base44.functions.invoke('addClient', {
        email: data.email,
        full_name: data.full_name,
        phone: data.phone,
        user_type: data.user_type || 'client',
        advisor_id: data.advisor_id || '',
        advisor_email: advisors.find(a => a.id === data.advisor_id)?.email || '',
      });
      if (res?.data?.error) throw new Error(res.data.error);
      return res.data;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['allUsers'] });
      queryClient.invalidateQueries({ queryKey: ['allowedUsers'] });
      queryClient.invalidateQueries({ queryKey: ['allAssignments'] });
      queryClient.invalidateQueries({ queryKey: ['advisorAssignments'] });
      setAddClientMsg(
        result?.already_exists
          ? 'המשתמש כבר קיים במערכת — הנתונים הקיימים נשמרו ולא נדרסו.'
          : 'המשתמש נוסף בהצלחה'
      );
      setNewClientName('');
      setNewClientEmail('');
      setNewClientPhone('');
      setSelectedAdvisor('');
      setNewUserType('client');
      setTimeout(() => {
        setAddClientMsg('');
        setShowAddClientDialog(false);
      }, 2500);
    },
    onError: (e) => {
      setAddClientMsg(e?.message || 'שגיאה בהוספת המשתמש');
    },
  });

  // Merge Users and AllowedUsers - show all allowed users
  const emailKey = (value) => (value || '').toLowerCase().trim();
  // A deleted user leaves a tombstone (registration record marked deleted). Their
  // account record can be re-created by the platform — it must never come back.
  const deletedEmails = new Set(
    allowedUsers.filter(a => a.is_deleted).map(a => emailKey(a.email)).filter(Boolean)
  );
  const userEmails = new Set(allUsers.map(u => emailKey(u.email)));
  const seenAllowedEmails = new Set();
  const allowedUsersNotInSystem = allowedUsers
    .filter(au => {
      if (au.is_deleted) return false;
      const key = emailKey(au.email);
      if (!key || userEmails.has(key) || seenAllowedEmails.has(key)) return false;
      seenAllowedEmails.add(key);
      return true;
    })
    .map(au => ({
      id: au.id,
      email: au.email,
      full_name: au.full_name,
      user_type: au.user_type,
      allowedUserId: au.id,
      phone: au.phone || '',
      personal_code: au.personal_code || '',
      created_date: au.created_date
    }));

  const combinedUsers = [
    ...allUsers.filter(u => !deletedEmails.has(emailKey(u.email))),
    ...allowedUsersNotInSystem,
  ].sort((a, b) => new Date(b.created_date) - new Date(a.created_date));

  // Anyone who is not an advisor or an admin is a client — this keeps the
  // counts adding up even for older records saved without a user type.
  const clients = combinedUsers.filter(u => u.user_type !== 'advisor' && u.user_type !== 'admin');
  const advisors = combinedUsers.filter(u => u.user_type === 'advisor' || u.user_type === 'admin');
  const admins = combinedUsers.filter(u => u.user_type === 'admin');

  // Get advisor for a client from assignments (by ID or email)
  const getClientAssignment = (client) => {
    return assignments.find(a =>
      (!!client.id && a.client_id === client.id) || emailKey(a.client_email) === emailKey(client.email)
    );
  };

  // Count unassigned clients
  const unassignedClients = clients.filter(u => !getClientAssignment(u));

  // Live distribution of clients across advisors and admins (no fixed list)
  const advisorGroups = buildAdvisorGroups({ clients, assignments, advisors });
  const groupKeyByClient = new Map();
  for (const group of advisorGroups) {
    for (const client of group.clients) {
      groupKeyByClient.set(emailKey(client.email) || client.id, group.key);
    }
  }
  const advisorKeyOfClient = (client) => groupKeyByClient.get(emailKey(client.email) || client.id) || 'unassigned';

  // Filter by user type first
  let displayedUsers = combinedUsers;
  if (userFilter === 'clients') {
    displayedUsers = clients;
  } else if (userFilter === 'advisors') {
    displayedUsers = combinedUsers.filter(u => u.user_type === 'advisor');
  } else if (userFilter === 'admins') {
    displayedUsers = admins;
  } else if (userFilter === 'unassigned') {
    displayedUsers = unassignedClients;
  }

  // Advisor filter — show only the clients that belong to one advisor/admin
  if (advisorFilter !== 'all') {
    displayedUsers = displayedUsers.filter(u => u.user_type === 'client' && advisorKeyOfClient(u) === advisorFilter);
  }

  // Then apply search filter
  const filteredUsers = displayedUsers.filter(u =>
    u.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    u.email?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Clients can be selected for bulk assign / bulk delete in every view
  const isClientRow = (u) => u.user_type !== 'advisor' && u.user_type !== 'admin';
  const selectableUsers = filteredUsers.filter(isClientRow);
  const showCheckboxes = selectableUsers.length > 0;

  const handleChangeUserType = async (userId, allowedUserId, newType, userEmail) => {
    try {
      // Update User entity - also sync the built-in "role" field so platform
      // permissions (which rely on role, not user_type) stay in sync for admins
      if (userId) {
        await base44.entities.User.update(userId, {
          user_type: newType,
          role: newType === 'admin' ? 'admin' : 'user'
        });
      }
      // Update AllowedUser by ID if known, otherwise find by email
      if (allowedUserId) {
        await base44.entities.AllowedUser.update(allowedUserId, { user_type: newType });
      } else if (userEmail) {
        const found = await base44.entities.AllowedUser.filter({ email: userEmail });
        if (found.length > 0) {
          await base44.entities.AllowedUser.update(found[0].id, { user_type: newType });
        } else {
          // Create AllowedUser if doesn't exist
          await base44.entities.AllowedUser.create({ email: userEmail, user_type: newType });
        }
      }
      queryClient.invalidateQueries({ queryKey: ['allUsers'] });
      queryClient.invalidateQueries({ queryKey: ['allowedUsers'] });
    } catch (e) {
      console.error('Failed to change user type', e);
      alert('שגיאה בעדכון התפקיד. ייתכן שאין לך הרשאות מספיקות.');
    }
  };

  const handleAssignClient = async () => {
    if (selectedClient) {
      // Remove existing assignment first
      const existingAssignment = getClientAssignment(selectedClient);
      if (existingAssignment) {
        await deleteAssignmentMutation.mutateAsync(existingAssignment.id);
      }

      // Create new assignment if advisor selected
      if (selectedAdvisor && selectedAdvisor !== 'none') {
        const selectedAdvisorUser = advisors.find(a => a.id === selectedAdvisor);
        await createAssignmentMutation.mutateAsync({
          client_id: selectedClient.id,
          client_email: selectedClient.email,
          client_name: selectedClient.full_name || '',
          advisor_id: selectedAdvisor,
          advisor_email: selectedAdvisorUser?.email || ''
        });
      }

      setShowAssignDialog(false);
      setSelectedClient(null);
      setSelectedAdvisor('');
    }
  };

  const handleViewClient = async (client) => {
    // Fetch directly from API to get the most up-to-date user ID
    // (avoids stale cache or duplicate entity issues)
    let clientId = client.id;
    try {
      const users = await base44.entities.User.filter({ email: client.email });
      // Pick the user with the most recent last_login_date, as that's the active one
      if (users.length > 0) {
        const sorted = users.sort((a, b) => new Date(b.last_login_date || 0) - new Date(a.last_login_date || 0));
        clientId = sorted[0].id;
      }
    } catch (e) {
      console.log('Could not fetch user by email, using existing id', e);
    }
    sessionStorage.setItem('viewingClient', JSON.stringify({
      id: clientId,
      full_name: client.custom_name || client.full_name || client.email,
      email: client.email,
    }));
    window.location.href = createPageUrl('Home');
  };

  // Opens the client's direct WhatsApp link (activation message + personal code).
  const handleOpenWhatsappLink = async (userRow) => {
    const linkKey = userRow.id || userRow.email;
    if (!linkKey) return;
    setGeneratingLinkFor(linkKey);
    try {
      const res = await base44.functions.invoke('getUserWhatsappLink', {
        user_id: userRow.id || '',
        email: userRow.email || '',
      });
      if (res?.data?.link) {
        window.open(res.data.link, '_blank', 'noopener,noreferrer');
      }
    } catch (e) {
      console.error('Failed to generate WhatsApp link', e);
    }
    setGeneratingLinkFor(null);
  };

  const handleRemoveAdvisor = async (client) => {
    const existingAssignment = getClientAssignment(client);
    if (existingAssignment) {
      await deleteAssignmentMutation.mutateAsync(existingAssignment.id);
    }
  };

  const handleBulkAssign = async () => {
    if (!bulkAdvisor || selectedClients.size === 0) return;
    setBulkAssigning(true);
    const selectedAdvisorUser = advisors.find(a => a.id === bulkAdvisor);
    for (const clientId of selectedClients) {
      const client = combinedUsers.find(u => u.id === clientId);
      if (!client) continue;
      const existing = getClientAssignment(client);
      if (existing) await base44.entities.ClientAdvisorAssignment.delete(existing.id);
      await base44.entities.ClientAdvisorAssignment.create({
        client_id: client.id,
        client_email: client.email,
        client_name: client.full_name || '',
        advisor_id: bulkAdvisor,
        advisor_email: selectedAdvisorUser?.email || ''
      });
    }
    queryClient.invalidateQueries({ queryKey: ['allAssignments'] });
    setSelectedClients(new Set());
    setBulkAdvisor('');
    setShowBulkAssignDialog(false);
    setBulkAssigning(false);
  };

  const handleBulkDelete = async () => {
    if (selectedClients.size === 0) return;
    setBulkDeleting(true);
    const failedEmails = [];
    for (const clientId of selectedClients) {
      const client = combinedUsers.find(u => u.id === clientId);
      if (!client) continue;
      try {
        // Same server-side deletion as the single-user action
        const res = await base44.functions.invoke('deleteUser', {
          email: client.email || '',
          user_id: client.id || '',
        });
        if (res?.data?.success === false) failedEmails.push(client.email || client.full_name || '');
      } catch (e) {
        console.error('Error deleting client:', e);
        failedEmails.push(client.email || client.full_name || '');
      }
    }
    await queryClient.refetchQueries({ queryKey: ['allUsers'] });
    await queryClient.refetchQueries({ queryKey: ['allowedUsers'] });
    await queryClient.refetchQueries({ queryKey: ['allAssignments'] });
    await queryClient.refetchQueries({ queryKey: ['advisorAssignments'] });
    setSelectedClients(new Set());
    setShowBulkDeleteDialog(false);
    setBulkDeleting(false);
    if (failedEmails.length > 0) {
      alert(`לא ניתן היה למחוק ${failedEmails.length} לקוחות: ${failedEmails.join(', ')}`);
    }
  };

  const getAdvisorName = (client) => {
    const assignment = getClientAssignment(client);
    if (assignment) {
      const advisor = advisors.find(a => a.id === assignment.advisor_id);
      return advisor?.full_name || advisor?.email || assignment.advisor_email || 'לא משויך';
    }
    return 'לא משויך';
  };

  if (!user || user.user_type !== 'admin') {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Card className="p-8 text-center border-0 shadow-2xl bg-white/90 backdrop-blur-xl">
          <h2 className="text-xl font-bold text-slate-800 mb-2">אין גישה</h2>
          <p className="text-slate-500">עמוד זה זמין למנהלי מערכת בלבד</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto">
      <div className="mb-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-4xl font-bold bg-gradient-to-r from-slate-800 via-purple-700 to-indigo-700 bg-clip-text text-transparent">ניהול מערכת</h1>
            <p className="text-slate-500 mt-2 text-lg">ניהול משתמשים, הגדרת תפקידים ושיוך לקוחות ליועצים</p>
          </div>
          <Button 
            onClick={() => setShowAddClientDialog(true)}
            className="bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 shadow-lg"
          >
            <Users className="w-4 h-4 ml-2" />
            הוסף משתמש חדש
          </Button>
        </div>

      </div>

      {/* Logo Uploaders */}
      <LogoUploader />
      <NavbarLogoUploader />

      {/* Manual macro rates editor (admin updates BoI + prime, inflation stays auto) */}
      <MacroRatesEditor />

      {/* Bulk phone update from PDF */}
      <PhoneBulkUpdate />

      {/* Conversation History */}
      <ConversationHistory />

      {/* Personal Codes & WhatsApp Bot Phone */}
      <Card className="mb-6 border-0 shadow-xl shadow-slate-200/50 bg-white/90 backdrop-blur-xl">
        <CardHeader className="border-b border-slate-100 bg-gradient-to-r from-slate-50 to-slate-100/50">
          <CardTitle className="flex items-center gap-3 text-slate-800">
            <div className="p-2 rounded-xl bg-indigo-100">
              <Key className="w-5 h-5 text-indigo-600" />
            </div>
            קודים אישיים וזיהוי ווצאפ
          </CardTitle>
        </CardHeader>
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 items-start">
            <div className="flex-1 w-full">
              <Label className="text-[#105330] font-semibold mb-2 block">מספר טלפון הבוט בווצאפ (מזוהה אוטומטית - ניתן לערוך ידנית)</Label>
              <Input
                placeholder="לדוגמה: 972501234567"
                value={whatsappPhoneInput}
                onChange={(e) => setWhatsappPhoneInput(e.target.value)}
                className="border-slate-200 focus:border-indigo-400 rounded-xl"
              />
            </div>
            <Button
              onClick={async () => {
                try {
                  const existing = await base44.entities.SiteSettings.filter({ key: 'whatsapp_bot_phone' });
                  if (existing[0]) {
                    await base44.entities.SiteSettings.update(existing[0].id, { value: whatsappPhoneInput });
                  } else {
                    await base44.entities.SiteSettings.create({ key: 'whatsapp_bot_phone', value: whatsappPhoneInput });
                  }
                  setWhatsappBotPhone(whatsappPhoneInput);
                  queryClient.invalidateQueries({ queryKey: ['allUsers'] });
                } catch (e) { console.error(e); }
              }}
              className="bg-[#105330] hover:bg-[#0d4027] rounded-xl shadow-lg sm:mt-7"
            >
              <Save className="w-4 h-4 ml-2" />
              שמור מספר
            </Button>
          </div>
          <div className="flex items-center gap-3 pt-2 border-t border-slate-100 flex-wrap">
            <Button
              onClick={async () => {
                setGeneratingCodes(true);
                try {
                  const res = await base44.functions.invoke('generatePersonalCodes', {});
                  setCodesResult(res.data);
                  queryClient.invalidateQueries({ queryKey: ['allUsers'] });
                } catch (e) { console.error(e); }
                setGeneratingCodes(false);
              }}
              disabled={generatingCodes}
              className="bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 rounded-xl shadow-lg"
            >
              {generatingCodes ? <><Loader2 className="w-4 h-4 ml-2 animate-spin" /> מחולל...</> : <><Key className="w-4 h-4 ml-2" /> חולל קודים למשתמשים ללא קוד</>}
            </Button>
            {codesResult && (
              <span className="text-sm text-emerald-600 font-medium">
                נוצרו {codesResult.generated} קודים חדשים ({codesResult.skipped} כבר היו)
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <Card className="border-0 shadow-xl shadow-purple-100/50 bg-gradient-to-br from-purple-50 to-indigo-50 overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-purple-500 to-indigo-500" />
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-purple-500 to-indigo-600 shadow-lg shadow-purple-500/30">
                <Shield className="w-7 h-7 text-white" />
              </div>
              <div>
                <p className="text-sm text-purple-600 font-medium">מנהלים</p>
                <p className="text-3xl font-bold text-slate-800">
                  {allUsers.filter(u => u.user_type === 'admin').length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-xl shadow-blue-100/50 bg-gradient-to-br from-blue-50 to-cyan-50 overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-blue-500 to-cyan-500" />
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-500 to-cyan-600 shadow-lg shadow-blue-500/30">
                <Briefcase className="w-7 h-7 text-white" />
              </div>
              <div>
                <p className="text-sm text-blue-600 font-medium">יועצים</p>
                <p className="text-3xl font-bold text-slate-800">{advisors.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-xl shadow-emerald-100/50 bg-gradient-to-br from-emerald-50 to-teal-50 overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-emerald-500 to-teal-500" />
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 shadow-lg shadow-emerald-500/30">
                <Users className="w-7 h-7 text-white" />
              </div>
              <div>
                <p className="text-sm text-emerald-600 font-medium">לקוחות</p>
                <p className="text-3xl font-bold text-slate-800">{clients.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter Tabs */}
      <Card className="mb-6 border-0 shadow-xl shadow-slate-200/50 bg-white/90 backdrop-blur-xl">
        <CardContent className="p-5">
          <div className="flex gap-2 mb-4 flex-wrap">
            <Button
              onClick={() => setUserFilter('all')}
              variant={userFilter === 'all' ? 'default' : 'outline'}
              className={`rounded-xl ${userFilter === 'all' ? 'bg-gradient-to-r from-slate-700 to-slate-600 text-white' : 'border-slate-200 text-slate-600'}`}
            >
              <Users className="w-4 h-4 ml-2" />
              כולם ({combinedUsers.length})
            </Button>
            <Button
              onClick={() => setUserFilter('clients')}
              variant={userFilter === 'clients' ? 'default' : 'outline'}
              className={`rounded-xl ${userFilter === 'clients' ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white' : 'border-emerald-200 text-emerald-600'}`}
            >
              <User className="w-4 h-4 ml-2" />
              לקוחות ({clients.length})
            </Button>
            <Button
              onClick={() => setUserFilter('advisors')}
              variant={userFilter === 'advisors' ? 'default' : 'outline'}
              className={`rounded-xl ${userFilter === 'advisors' ? 'bg-gradient-to-r from-blue-500 to-cyan-500 text-white' : 'border-blue-200 text-blue-600'}`}
            >
              <Briefcase className="w-4 h-4 ml-2" />
              יועצים ({advisors.filter(u => u.user_type === 'advisor').length})
            </Button>
            <Button
              onClick={() => setUserFilter('admins')}
              variant={userFilter === 'admins' ? 'default' : 'outline'}
              className={`rounded-xl ${userFilter === 'admins' ? 'bg-gradient-to-r from-purple-500 to-indigo-500 text-white' : 'border-purple-200 text-purple-600'}`}
            >
              <Shield className="w-4 h-4 ml-2" />
              מנהלים ({admins.length})
            </Button>
            <Button
              onClick={() => setUserFilter('unassigned')}
              variant={userFilter === 'unassigned' ? 'default' : 'outline'}
              className={`rounded-xl ${userFilter === 'unassigned' ? 'bg-gradient-to-r from-orange-500 to-red-500 text-white' : 'border-orange-200 text-orange-600'}`}
            >
              <Unlink className="w-4 h-4 ml-2" />
              ללא יועץ ({unassignedClients.length})
            </Button>
          </div>

          {/* Advisor filter — built from the live assignments, no fixed list */}
          <div className="flex items-center gap-2 mb-4 flex-wrap">
            <span className="text-sm font-semibold text-slate-500">סינון לפי יועץ:</span>
            <button
              onClick={() => setAdvisorFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${advisorFilter === 'all' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'}`}
            >
              כולם
            </button>
            {advisorGroups.map(group => (
              <button
                key={group.key}
                onClick={() => {
                  setAdvisorFilter(advisorFilter === group.key ? 'all' : group.key);
                  setUserFilter('clients');
                }}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${advisorFilter === group.key ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'}`}
              >
                {group.name} ({group.clients.length})
                {group.user_type === 'admin' && <span className="text-[10px] mr-1 opacity-80">מנהל</span>}
              </button>
            ))}
          </div>

          {advisorFilter !== 'all' && (
            <div className="flex items-center justify-between gap-3 mb-4 p-3 rounded-xl bg-indigo-50 border border-indigo-100 flex-wrap">
              <span className="text-sm text-indigo-800">
                מציג {filteredUsers.length} לקוחות של{' '}
                <strong>{advisorGroups.find(g => g.key === advisorFilter)?.name || 'ללא יועץ'}</strong>
              </span>
              <Button
                onClick={() => {
                  setSelectedClients(new Set(filteredUsers.map(u => u.id)));
                  setShowBulkAssignDialog(true);
                }}
                disabled={filteredUsers.length === 0}
                className="bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 rounded-xl shadow-lg"
              >
                <Link2 className="w-4 h-4 ml-2" />
                העבר את כל {filteredUsers.length} הלקוחות ליועץ אחר
              </Button>
            </div>
          )}

          <div className="relative">
            <Search className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
            <Input
              placeholder="חיפוש משתמש לפי שם או אימייל..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pr-12 py-6 text-lg border-slate-200 focus:border-indigo-400 rounded-xl"
            />
          </div>
        </CardContent>
      </Card>

      {/* Users Table */}
      <Card className="border-0 shadow-xl shadow-slate-200/50 bg-white/90 backdrop-blur-xl overflow-hidden">
        <CardHeader className="border-b border-slate-100 bg-gradient-to-r from-slate-50 to-slate-100/50">
          <CardTitle className="flex items-center justify-between">
            <div className="flex items-center gap-3 text-slate-800">
              <div className="p-2 rounded-xl bg-indigo-100">
                <UserCog className="w-5 h-5 text-indigo-600" />
              </div>
              {userFilter === 'all' && `כל המשתמשים (${filteredUsers.length})`}
              {userFilter === 'clients' && `לקוחות (${filteredUsers.length})`}
              {userFilter === 'advisors' && `יועצים (${filteredUsers.length})`}
              {userFilter === 'admins' && `מנהלים (${filteredUsers.length})`}
              {userFilter === 'unassigned' && `לקוחות ללא יועץ (${filteredUsers.length})`}
            </div>
            {selectedClients.size > 0 && (
              <div className="flex gap-2">
                <Button
                  onClick={() => setShowBulkAssignDialog(true)}
                  className="bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 rounded-xl shadow-lg"
                >
                  <Link2 className="w-4 h-4 ml-2" />
                  שייך {selectedClients.size} לקוחות ליועץ
                </Button>
                <Button
                  onClick={() => setShowBulkDeleteDialog(true)}
                  className="bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 rounded-xl shadow-lg"
                >
                  <Trash2 className="w-4 h-4 ml-2" />
                  מחק {selectedClients.size} לקוחות
                </Button>
              </div>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/50">
                  {showCheckboxes && (
                    <TableHead className="w-10">
                      <input
                        type="checkbox"
                        className="w-4 h-4 rounded cursor-pointer"
                        checked={selectableUsers.length > 0 && selectableUsers.every(u => selectedClients.has(u.id))}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedClients(new Set(selectableUsers.map(u => u.id)));
                          } else {
                            setSelectedClients(new Set());
                          }
                        }}
                      />
                    </TableHead>
                  )}
                  <TableHead className="text-right font-semibold text-slate-600">שם</TableHead>
                  <TableHead className="text-right font-semibold text-slate-600">אימייל</TableHead>
                  <TableHead className="text-right font-semibold text-slate-600">תפקיד</TableHead>
                  <TableHead className="text-right font-semibold text-slate-600">יועץ משויך</TableHead>
                  <TableHead className="text-right font-semibold text-slate-600">קוד אישי</TableHead>
                  <TableHead className="text-right font-semibold text-slate-600">תאריך הצטרפות</TableHead>
                  <TableHead className="text-right font-semibold text-slate-600">פעולות</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.map((u) => (
                  <TableRow key={u.id} className="hover:bg-slate-50/50 transition-colors">
                    {showCheckboxes && (
                      <TableCell>
                        {isClientRow(u) && (
                          <input
                            type="checkbox"
                            className="w-4 h-4 rounded cursor-pointer"
                            checked={selectedClients.has(u.id)}
                            onChange={(e) => {
                              const next = new Set(selectedClients);
                              if (e.target.checked) next.add(u.id);
                              else next.delete(u.id);
                              setSelectedClients(next);
                            }}
                          />
                        )}
                      </TableCell>
                    )}
                    <TableCell className="font-semibold text-slate-800">
                      {u.custom_name || u.full_name || 'ללא שם'}
                    </TableCell>
                    <TableCell className="text-slate-600">{u.email}</TableCell>
                    <TableCell>
                      <Select 
                        value={u.user_type} 
                        onValueChange={(newType) => handleChangeUserType(u.id, u.allowedUserId, newType, u.email)}
                      >
                        <SelectTrigger className="w-32 h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="client">לקוח</SelectItem>
                          <SelectItem value="advisor">יועץ</SelectItem>
                          <SelectItem value="admin">מנהל</SelectItem>
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      {u.user_type === 'client' ? (
                        getClientAssignment(u) ? (
                          <div className="flex items-center gap-2">
                            <Badge className="bg-emerald-100 text-emerald-700 border-0 px-3 py-1">
                              <Check className="w-3 h-3 ml-1" />
                              {getAdvisorName(u)}
                            </Badge>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                const assignment = getClientAssignment(u);
                                if (assignment) {
                                  await deleteAssignmentMutation.mutateAsync(assignment.id);
                                }
                              }}
                              className="text-red-500 hover:text-red-700 hover:bg-red-50 h-8 w-8 p-0"
                            >
                              <Unlink className="w-4 h-4" />
                            </Button>
                          </div>
                        ) : (
                          <Badge variant="outline" className="bg-slate-50 text-slate-500 border-slate-200">
                            <X className="w-3 h-3 ml-1" />
                            לא משויך
                          </Badge>
                        )
                      ) : '-'}
                    </TableCell>
                    <TableCell>
                      {u.personal_code || u.email ? (
                        <div className="flex items-center gap-2">
                          {u.personal_code ? (
                            <span className="bg-indigo-100 text-indigo-700 px-2 py-1 rounded-md font-mono font-bold text-sm">{u.personal_code}</span>
                          ) : (
                            <span className="bg-amber-100 text-amber-700 px-2 py-1 rounded-md font-bold text-xs">אין קוד</span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenWhatsappLink(u)}
                            disabled={generatingLinkFor === (u.id || u.email)}
                            className="inline-flex items-center gap-1 text-white text-xs font-medium bg-blue-600 hover:bg-blue-700 px-2 py-1 rounded-md transition-colors disabled:opacity-50"
                          >
                            {generatingLinkFor === (u.id || u.email) ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <MessageCircle className="w-3 h-3" />
                            )}
                            קישור אישי
                          </button>
                          <CopyPersonalLinkButton client={u} />
                        </div>
                      ) : (
                        <span className="text-slate-300 text-xs">אין קוד</span>
                      )}
                    </TableCell>
                    <TableCell className="text-slate-500">
                      {format(new Date(u.created_date), 'dd/MM/yyyy')}
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        {u.user_type === 'client' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleViewClient(u)}
                            className="border-indigo-200 text-indigo-600 hover:bg-indigo-50 rounded-xl"
                          >
                            <Eye className="w-4 h-4 ml-1" />
                            צפה
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setEditUser(u);
                            setEditName(u.custom_name || u.full_name || '');
                            setEditEmail(u.email || '');
                            setEditPhone(u.phone || '');
                            setShowEditDialog(true);
                          }}
                          className="border-[#105330]/30 text-[#105330] hover:bg-[#105330]/10 rounded-xl"
                        >
                          <Pencil className="w-4 h-4" />
                        </Button>
                        {u.user_type === 'client' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSelectedClient(u);
                              const assignment = getClientAssignment(u);
                              setSelectedAdvisor(assignment?.advisor_id || 'none');
                              setShowAssignDialog(true);
                            }}
                            className="border-indigo-200 text-indigo-600 hover:bg-indigo-50 rounded-xl"
                          >
                            <Link2 className="w-4 h-4 ml-1" />
                            {getClientAssignment(u) ? 'החלף יועץ' : 'שייך ליועץ'}
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDeleteUser(u)}
                          className="border-red-200 text-red-600 hover:bg-red-50 rounded-xl"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Assign Client Dialog */}
      <Dialog open={showAssignDialog} onOpenChange={setShowAssignDialog}>
        <DialogContent className="sm:max-w-md border-0 shadow-2xl" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-xl text-slate-800">שיוך לקוח ליועץ</DialogTitle>
          </DialogHeader>
          <div className="py-6">
            <p className="text-slate-600 mb-4">
              שיוך הלקוח <strong className="text-slate-800">{selectedClient?.full_name || selectedClient?.email}</strong> ליועץ:
            </p>
            <Select value={selectedAdvisor} onValueChange={setSelectedAdvisor}>
              <SelectTrigger className="border-slate-200 rounded-xl py-6">
                <SelectValue placeholder="בחר יועץ" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">ללא יועץ (הסר שיוך)</SelectItem>
                {advisors.map((advisor) => (
                  <SelectItem key={advisor.id} value={advisor.id}>
                    {advisor.full_name || advisor.email} {advisor.user_type === 'admin' && '(מנהל)'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAssignDialog(false)} className="rounded-xl border-slate-200">
              ביטול
            </Button>
            <Button 
              onClick={handleAssignClient}
              className="bg-gradient-to-r from-[#105330] to-[#1a7a4a] hover:from-[#0d4027] hover:to-[#105330] rounded-xl shadow-lg"
            >
              {selectedAdvisor === 'none' ? 'הסר שיוך' : 'שייך לקוח'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog open={showEditDialog} onOpenChange={(open) => {
        setShowEditDialog(open);
        if (!open) setSaveSuccess(false);
      }}>
        <DialogContent className="sm:max-w-md border-0 shadow-2xl" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-xl text-slate-800">עריכת פרטי משתמש</DialogTitle>
          </DialogHeader>
          <div className="py-6 space-y-4">
            <div className="space-y-2">
              <Label className="text-[#105330] font-semibold">שם מלא</Label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="border-[#105330]/30 rounded-xl py-6"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[#105330] font-semibold">אימייל</Label>
              <Input
                value={editEmail}
                disabled
                className="border-[#105330]/30 rounded-xl py-6 bg-slate-100 text-slate-500"
              />
              <p className="text-xs text-slate-400">לא ניתן לשנות אימייל</p>
            </div>
            <div className="space-y-2">
              <Label className="text-[#105330] font-semibold">מספר טלפון</Label>
              <Input
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="לדוגמה: 0501234567"
                className="border-[#105330]/30 rounded-xl py-6"
              />
              <p className="text-xs text-slate-400">מספר הטלפון משמש את הסוכן בווצאפ לזיהוי הלקוח</p>
            </div>
            {saveSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 font-medium text-center">
                ✓ הפרטים נשמרו בהצלחה
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEditDialog(false)} className="rounded-xl border-slate-200">
              סגור
            </Button>
            <Button 
              onClick={async () => {
                // Normalize phone to local Israeli format 05XXXXXXXX
                let normalizedPhone = editPhone.replace(/[\s\-()]/g, '');
                if (normalizedPhone.startsWith('+972')) normalizedPhone = '0' + normalizedPhone.slice(4);
                else if (normalizedPhone.startsWith('972')) normalizedPhone = '0' + normalizedPhone.slice(3);
                else if (normalizedPhone.startsWith('00972')) normalizedPhone = '0' + normalizedPhone.slice(5);

                // Only update User entity if the user is in the system (id !== allowedUserId)
                if (editUser.id && editUser.id !== editUser.allowedUserId) {
                  try {
                    await base44.entities.User.update(editUser.id, { custom_name: editName, phone: normalizedPhone });
                  } catch (e) { console.error('Failed to update User:', e); }
                }
                // Always update or create AllowedUser
                try {
                  if (editUser.allowedUserId) {
                    await base44.entities.AllowedUser.update(editUser.allowedUserId, { full_name: editName, phone: normalizedPhone });
                  } else if (editUser.email) {
                    const found = await base44.entities.AllowedUser.filter({ email: editUser.email });
                    if (found.length > 0) {
                      await base44.entities.AllowedUser.update(found[0].id, { full_name: editName, phone: normalizedPhone });
                    } else {
                      await base44.entities.AllowedUser.create({ 
                        email: editUser.email, 
                        full_name: editName, 
                        phone: normalizedPhone,
                        user_type: editUser.user_type || 'client' 
                      });
                    }
                  }
                } catch (e) { console.error('Failed to update AllowedUser:', e); }
                setSaveSuccess(true);
                queryClient.invalidateQueries({ queryKey: ['allUsers'] });
                queryClient.invalidateQueries({ queryKey: ['allowedUsers'] });
              }}
              disabled={updateUserMutation.isPending}
              className="bg-gradient-to-r from-[#105330] to-[#1a7a4a] hover:from-[#0d4027] hover:to-[#105330] rounded-xl shadow-lg"
            >
              {updateUserMutation.isPending ? 'שומר...' : 'שמור'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Assign Dialog */}
      <Dialog open={showBulkAssignDialog} onOpenChange={setShowBulkAssignDialog}>
        <DialogContent className="sm:max-w-md border-0 shadow-2xl" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-xl text-slate-800">שיוך {selectedClients.size} לקוחות ליועץ</DialogTitle>
          </DialogHeader>
          <div className="py-6">
            <p className="text-slate-600 mb-4">בחר יועץ לשיוך כל הלקוחות הנבחרים:</p>
            <Select value={bulkAdvisor} onValueChange={setBulkAdvisor}>
              <SelectTrigger className="border-slate-200 rounded-xl py-6">
                <SelectValue placeholder="בחר יועץ" />
              </SelectTrigger>
              <SelectContent>
                {advisors.map((advisor) => (
                  <SelectItem key={advisor.id} value={advisor.id}>
                    {advisor.full_name || advisor.email} {advisor.user_type === 'admin' && '(מנהל)'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowBulkAssignDialog(false)} className="rounded-xl border-slate-200">
              ביטול
            </Button>
            <Button
              onClick={handleBulkAssign}
              disabled={!bulkAdvisor || bulkAssigning}
              className="bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 rounded-xl shadow-lg"
            >
              {bulkAssigning ? 'משייך...' : `שייך ${selectedClients.size} לקוחות`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Dialog */}
      <Dialog open={showBulkDeleteDialog} onOpenChange={setShowBulkDeleteDialog}>
        <DialogContent className="sm:max-w-md border-0 shadow-2xl" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-xl text-red-700">מחיקת {selectedClients.size} לקוחות</DialogTitle>
          </DialogHeader>
          <div className="py-6">
            <p className="text-slate-600">
              האם אתה בטוח שברצונך למחוק <strong className="text-red-700">{selectedClients.size}</strong> לקוחות מהמערכת? פעולה זו אינה הפיכה.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowBulkDeleteDialog(false)} className="rounded-xl border-slate-200">
              ביטול
            </Button>
            <Button
              onClick={handleBulkDelete}
              disabled={bulkDeleting}
              className="bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 rounded-xl shadow-lg"
            >
              {bulkDeleting ? 'מוחק...' : `מחק ${selectedClients.size} לקוחות`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add User Dialog */}
      <Dialog open={showAddClientDialog} onOpenChange={setShowAddClientDialog}>
        <DialogContent className="sm:max-w-md border-0 shadow-2xl" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-xl text-slate-800">הוספת משתמש חדש</DialogTitle>
          </DialogHeader>
          <div className="py-6 space-y-4">
            <div className="space-y-2">
              <Label className="text-[#105330] font-semibold">תפקיד</Label>
              <Select value={newUserType} onValueChange={setNewUserType}>
                <SelectTrigger className="border-[#105330]/30 rounded-xl py-6">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="client">לקוח</SelectItem>
                  <SelectItem value="advisor">יועץ</SelectItem>
                  <SelectItem value="admin">מנהל</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-[#105330] font-semibold">שם מלא</Label>
              <Input
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="הזן שם מלא"
                className="border-[#105330]/30 rounded-xl py-6"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[#105330] font-semibold">אימייל</Label>
              <Input
                type="email"
                value={newClientEmail}
                onChange={(e) => setNewClientEmail(e.target.value)}
                placeholder="הזן אימייל"
                className="border-[#105330]/30 rounded-xl py-6"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[#105330] font-semibold">מספר טלפון</Label>
              <Input
                type="tel"
                value={newClientPhone}
                onChange={(e) => setNewClientPhone(e.target.value)}
                placeholder="לדוגמה: 0501234567"
                className="border-[#105330]/30 rounded-xl py-6"
              />
            </div>
            {newUserType === 'client' && (
              <div className="space-y-2">
                <Label className="text-[#105330] font-semibold">שיוך ליועץ</Label>
                <Select value={selectedAdvisor} onValueChange={setSelectedAdvisor}>
                  <SelectTrigger className="border-[#105330]/30 rounded-xl py-6">
                    <SelectValue placeholder="בחר יועץ" />
                  </SelectTrigger>
                  <SelectContent>
                    {advisors.map((advisor) => (
                      <SelectItem key={advisor.id} value={advisor.id}>
                        {advisor.full_name || advisor.email} {advisor.user_type === 'admin' && '(מנהל)'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {addClientMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 font-medium text-center">
                {addClientMsg}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddClientDialog(false)} className="rounded-xl border-slate-200">
              ביטול
            </Button>
            <Button 
              onClick={() => {
                const needsAdvisor = newUserType === 'client';
                if (newClientName && newClientEmail && newClientPhone && (!needsAdvisor || selectedAdvisor)) {
                  createClientMutation.mutate({
                    full_name: newClientName,
                    email: newClientEmail,
                    phone: newClientPhone,
                    user_type: newUserType,
                    advisor_id: selectedAdvisor
                  });
                }
              }}
              disabled={!newClientName || !newClientEmail || !newClientPhone || (newUserType === 'client' && !selectedAdvisor) || createClientMutation.isPending}
              className="bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 rounded-xl shadow-lg"
            >
              {createClientMutation.isPending ? 'יוצר...' : 'הוסף משתמש'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DataBackupPanel />
    </div>
  );
}