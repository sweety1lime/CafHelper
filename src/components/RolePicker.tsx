import { ROLES, type UserRole } from "../lib/roles";

export function RolePicker({ onPick }: { onPick: (role: UserRole) => void }) {
  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-1">
      <div className="mt-2 text-center">
        <h1 className="text-lg font-bold text-neutral-100">Кто ты на сервере?</h1>
        <p className="mt-1 text-xs text-neutral-500">
          От этого зависит, что показывать первым. Сменить можно в любой момент — ⚙ в шапке.
        </p>
      </div>

      <div className="space-y-2">
        {ROLES.map((r) => (
          <button
            key={r.id}
            onClick={() => onPick(r.id)}
            className="w-full rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2.5 text-left transition hover:bg-sky-500/25"
          >
            <span className="block text-sm font-semibold text-sky-200">{r.title}</span>
            <span className="mt-0.5 block text-xs text-neutral-400">{r.hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
