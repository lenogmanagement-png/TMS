import { KeyRound, Crown, UserCog, User } from "lucide-react";
import { Link } from "wouter";

export default function RoleAccess() {
  const roles = [
    { href: "/role-access/super-admin", icon: Crown, label: "Super Admin", description: "Full system access and control", color: "text-amber-600", bg: "bg-amber-50", border: "border-amber-100" },
    { href: "/role-access/admin", icon: UserCog, label: "Admin", description: "Manage users, departments and content", color: "text-brand-600", bg: "bg-brand-50", border: "border-brand-100" },
    { href: "/role-access/users", icon: User, label: "Users", description: "Standard access to assigned areas", color: "text-slate-600 dark:text-slate-400", bg: "bg-slate-50 dark:bg-slate-900", border: "border-slate-200 dark:border-slate-700" },
  ];

  return (
    <div className="space-y-8 pb-8">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-brand-100 rounded-xl text-brand-600 dark:bg-[#2D4A35] dark:text-white">
          <KeyRound size={24} />
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">Role Access</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            Manage access levels by role
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {roles.map(({ href, icon: Icon, label, description, color, bg, border }) => (
          <Link key={href} href={href}>
            <div className={`bg-white dark:bg-slate-800 rounded-xl border ${border} shadow-sm p-6 flex flex-col gap-3 hover:shadow-md transition-shadow cursor-pointer`}>
              <div className={`p-3 ${bg} rounded-xl w-fit`}>
                <Icon size={22} className={color} />
              </div>
              <div>
                <p className="font-semibold text-slate-800 dark:text-slate-200">{label}</p>
                <p className="text-sm text-slate-400 mt-0.5">{description}</p>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
