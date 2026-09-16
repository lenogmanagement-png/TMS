import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { User, Mail, ShieldCheck, Building2, Layers, Trash2, Pencil, Check, X, Camera, Loader2 } from "lucide-react";
import { useGetCurrentAuthUser, useListDepartments } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";
import { useUpload } from "@workspace/object-storage-web";

function Field({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string | null | undefined }) {
  return (
    <div className="flex items-start gap-5 py-5 border-b border-slate-100 dark:border-slate-700/50 last:border-0">
      <div className="p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl text-slate-400 shrink-0">
        <Icon size={20} />
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-1">{label}</p>
        <p className="text-base font-medium text-slate-800 dark:text-slate-200 truncate">{value || "—"}</p>
      </div>
    </div>
  );
}

export default function AccountProfile() {
  const { data: authData } = useGetCurrentAuthUser();
  const { data: deptData } = useListDepartments();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Name edit state
  const [editingName, setEditingName] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [savingName, setSavingName] = useState(false);

  // Avatar upload
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { uploadFile, isUploading } = useUpload({
    onSuccess: async (response) => {
      try {
        const res = await fetch("/api/users/me/avatar", {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ objectPath: response.objectPath }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error((body as { error?: string }).error ?? "Failed to save avatar");
        }
        await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
        await queryClient.invalidateQueries({ queryKey: ["users"] });
        toast({ title: "Photo updated", description: "Your profile photo has been saved." });
      } catch (err) {
        toast({
          title: "Error",
          description: err instanceof Error ? err.message : "Failed to save avatar",
          variant: "destructive",
        });
      }
    },
    onError: () => {
      toast({ title: "Upload failed", description: "Could not upload the image. Please try again.", variant: "destructive" });
    },
  });

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset so the same file can be re-selected
    e.target.value = "";

    if (!file.type.startsWith("image/")) {
      toast({ title: "Invalid file", description: "Please select an image file.", variant: "destructive" });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "File too large", description: "Please choose an image under 5 MB.", variant: "destructive" });
      return;
    }
    await uploadFile(file);
  };

  const user = authData?.user;
  const allDepts = deptData?.departments ?? [];

  const displayName = [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "—";
  const roleLabel = user?.role?.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) ?? "—";
  const parentDept = allDepts.find((d) => d.id === user?.parentDeptId);
  const subDept = allDepts.find((d) => d.id === user?.subDeptId);

  const initials =
    (user?.firstName?.[0] ?? "") + (user?.lastName?.[0] ?? "") ||
    user?.email?.[0]?.toUpperCase() ||
    "?";

  function startEditName() {
    setFirstName(user?.firstName ?? "");
    setLastName(user?.lastName ?? "");
    setEditingName(true);
  }

  function cancelEditName() {
    setEditingName(false);
  }

  async function saveNameEdit() {
    setSavingName(true);
    try {
      const res = await fetch("/api/users/me", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName: firstName.trim(), lastName: lastName.trim() }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? "Failed to update name");
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      setEditingName(false);
      toast({ title: "Name updated", description: "Your display name has been saved." });
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to update name",
        variant: "destructive",
      });
    } finally {
      setSavingName(false);
    }
  }

  async function handleDeleteAccount() {
    setDeleting(true);
    try {
      const res = await fetch("/api/users/me", { method: "DELETE", credentials: "include" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? "Failed to delete account");
      }
      navigate("/");
    } catch (err) {
      toast({
        title: "Error",
        description: err instanceof Error ? err.message : "Failed to delete account",
        variant: "destructive",
      });
      setDeleting(false);
      setDeleteDialogOpen(false);
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="max-w-3xl mx-auto space-y-8 pb-12"
    >
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Account Details</h1>
        <p className="text-base text-slate-500 dark:text-slate-400 mt-1.5">Your personal profile information.</p>
      </div>

      {/* Avatar card */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm p-8 flex items-center gap-8">
        {/* Clickable avatar with camera overlay */}
        <div className="relative shrink-0 group">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={handleAvatarFileChange}
            disabled={isUploading}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="relative w-28 h-28 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            title="Change profile photo"
          >
            {user?.profileImageUrl ? (
              <img
                src={user.profileImageUrl}
                alt="Profile"
                className="w-28 h-28 rounded-full border-2 border-slate-200 dark:border-slate-700 object-cover"
              />
            ) : (
              <div className="w-28 h-28 rounded-full bg-brand-100 dark:bg-[#0F1E17] flex items-center justify-center text-brand-700 dark:text-white font-bold text-4xl border-2 border-brand-100 dark:border-[#0F1E17]">
                {initials}
              </div>
            )}

            {/* Overlay: spinner while uploading, camera icon on hover */}
            <span
              className={[
                "absolute inset-0 rounded-full flex items-center justify-center transition-opacity",
                isUploading
                  ? "bg-black/40 opacity-100"
                  : "bg-black/0 opacity-0 group-hover:bg-black/40 group-hover:opacity-100",
              ].join(" ")}
            >
              {isUploading ? (
                <Loader2 size={28} className="text-white animate-spin" />
              ) : (
                <Camera size={24} className="text-white drop-shadow" />
              )}
            </span>
          </button>
        </div>

        <div className="min-w-0">
          <p className="text-2xl font-semibold text-slate-900 dark:text-slate-100 truncate">{displayName}</p>
          <p className="text-base text-slate-500 dark:text-slate-400 truncate mt-0.5">{user?.email ?? "—"}</p>
          <span className="inline-block mt-2.5 px-3 py-1 rounded-full text-sm font-semibold bg-brand-50 text-brand-700 capitalize">
            {roleLabel}
          </span>
          <p className="text-sm text-slate-400 dark:text-slate-500 mt-3">
            Click the photo to upload a new one · Max 5 MB
          </p>
        </div>
      </div>

      {/* Detail fields */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm px-8">

        {/* Full Name — editable */}
        <div className="flex items-start gap-5 py-5 border-b border-slate-100 dark:border-slate-700/50">
          <div className="p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl text-slate-400 shrink-0">
            <User size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-1">Full Name</p>
            {editingName ? (
              <div className="space-y-3">
                <div className="flex gap-3">
                  <div className="flex-1 space-y-1.5">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">First Name</p>
                    <Input
                      className="h-10 text-base"
                      placeholder="First name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") saveNameEdit(); if (e.key === "Escape") cancelEditName(); }}
                      autoFocus
                    />
                  </div>
                  <div className="flex-1 space-y-1.5">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Last Name</p>
                    <Input
                      className="h-10 text-base"
                      placeholder="Last name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") saveNameEdit(); if (e.key === "Escape") cancelEditName(); }}
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    className="h-9 px-4 text-sm gap-2"
                    onClick={saveNameEdit}
                    disabled={savingName}
                  >
                    <Check size={14} />
                    {savingName ? "Saving…" : "Save"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-9 px-4 text-sm gap-2 text-slate-500 dark:text-slate-400"
                    onClick={cancelEditName}
                    disabled={savingName}
                  >
                    <X size={14} />
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <p className="text-base font-medium text-slate-800 dark:text-slate-200">{displayName}</p>
                <button
                  onClick={startEditName}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                  title="Edit name"
                >
                  <Pencil size={15} />
                </button>
              </div>
            )}
          </div>
        </div>

        <Field icon={Mail} label="Email Address" value={user?.email} />
        <Field icon={ShieldCheck} label="Role" value={roleLabel} />
        <Field icon={Building2} label="Department" value={parentDept?.name} />
        <Field icon={Layers} label="Sub-department" value={subDept?.name} />
      </div>

      {/* Danger zone */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-red-200 dark:border-red-900/50 shadow-sm p-8">
        <h2 className="text-base font-semibold text-red-700 mb-1.5">Danger Zone</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">
          Permanently delete your account and sign out. All task data you created will remain in the system.
        </p>
        <Button
          variant="outline"
          size="lg"
          className="border-red-300 text-red-600 hover:bg-red-50 hover:border-red-400 gap-2.5"
          onClick={() => setDeleteDialogOpen(true)}
        >
          <Trash2 size={16} />
          Delete Account
        </Button>
      </div>

      {/* Confirmation dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <span className="block">
                This will permanently remove your login credentials and sign you out. You will not be able to log back in.
              </span>
              <span className="block text-slate-600 dark:text-slate-400">
                All task data in the system will be preserved — nothing is lost.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
              onClick={(e) => {
                e.preventDefault();
                handleDeleteAccount();
              }}
            >
              {deleting ? "Deleting…" : "Yes, delete my account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </motion.div>
  );
}
