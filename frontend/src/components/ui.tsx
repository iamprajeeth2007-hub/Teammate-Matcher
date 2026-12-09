import { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes, forwardRef, useState } from 'react';
export const Icon = ({ n, c = '' }: { n: string; c?: string }) => <span className={`material-symbols-outlined text-[20px] ${c}`} aria-hidden="true">{n}</span>;
export const Btn = ({ v = 'primary', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { v?: 'primary' | 'ghost' | 'green' | 'danger' }) => {
  const s = { primary: 'bg-primary-orange text-primary-text hover:bg-secondary-coral', ghost: 'bg-surface-card border border-warm-border hover:bg-light-neutral', green: 'bg-soft-green text-white hover:opacity-90', danger: 'bg-error-container text-on-error-container' }[v];
  return <button {...p} className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded font-label text-label-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${s} ${className}`} />;
};
export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`bg-surface-card border border-warm-border rounded-lg p-gutter-lg shadow-[0_1px_2px_rgba(41,39,34,.04)] ${className}`}>{children}</div>;
export const Chip = ({ children, tone = 'neutral', onClick }: { children: ReactNode; tone?: 'neutral' | 'green' | 'orange' | 'yellow'; onClick?: () => void }) => {
  const t = { neutral: 'bg-light-neutral text-neutral-40', green: 'bg-pale-green text-secondary-30', orange: 'bg-primary-95 text-primary-30', yellow: 'bg-tertiary-95 text-tertiary-20' }[tone];
  return <span onClick={onClick} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-sm font-label text-label-md ${t} ${onClick ? 'cursor-pointer' : ''}`}>{children}</span>;
};
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string }>(({ label, error, className = '', ...p }, ref) => (
  <label className="flex flex-col gap-1.5 font-label text-label-lg text-primary-text">{label}
    <input ref={ref} {...p} className={`px-3.5 py-2.5 rounded bg-surface-card border border-warm-border font-body text-body-md font-normal focus:outline-none focus:border-primary-orange focus:ring-2 focus:ring-primary-90 ${className}`} />
    {error && <span className="text-error text-body-sm font-normal">{error}</span>}</label>));
export const Area = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }>(({ label, ...p }, ref) => (
  <label className="flex flex-col gap-1.5 font-label text-label-lg text-primary-text">{label}
    <textarea ref={ref} rows={4} {...p} className="px-3.5 py-2.5 rounded bg-surface-card border border-warm-border font-body text-body-md font-normal focus:outline-none focus:border-primary-orange focus:ring-2 focus:ring-primary-90" /></label>));
export const Select = ({ label, value, onChange, options }: { label?: string; value: string; onChange: (v: string) => void; options: [string, string][] }) => (
  <label className="flex flex-col gap-1.5 font-label text-label-lg text-primary-text">{label}
    <select value={value} onChange={(e) => onChange(e.target.value)} className="px-3.5 py-2.5 rounded bg-surface-card border border-warm-border font-body text-body-md font-normal">{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>);
export const Spinner = () => <div className="p-10 flex justify-center"><div className="w-8 h-8 rounded-full border-4 border-warm-border border-t-primary-orange animate-spin" role="status" aria-label="Loading" /></div>;
export const Empty = ({ icon = 'inbox', title, hint, action }: { icon?: string; title: string; hint?: string; action?: ReactNode }) => (
  <div className="text-center p-10 flex flex-col items-center gap-2 border border-dashed border-warm-border rounded-lg bg-surface-card"><Icon n={icon} c="text-[36px] text-secondary-text" />
    <p className="font-title text-title-md">{title}</p>{hint && <p className="text-secondary-text text-body-md max-w-sm">{hint}</p>}{action}</div>);
export const ErrorBox = ({ error }: { error: unknown }) => error ? <div role="alert" className="p-3 rounded bg-error-container text-on-error-container text-body-md">{(error as Error).message}</div> : null;
export const Page = ({ title, sub, actions, children }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode }) => (
  <div className="flex flex-col gap-gutter-lg"><div className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
    <div><h1 className="font-headline text-headline-lg-mobile md:text-headline-lg">{title}</h1>{sub && <p className="text-body-lg text-neutral-40">{sub}</p>}</div>{actions}</div>{children}</div>);
export const Score = ({ v }: { v: number | null | undefined }) => v == null ? null : <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-pale-green text-secondary-30 font-label text-label-md tabular-nums">{Math.round(v)}% fit</span>;
export function TagPicker({ options, value, onChange, placeholder = 'Search…' }: { options: string[]; value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [t, setT] = useState(''); const hits = t ? options.filter((o) => o.toLowerCase().includes(t.toLowerCase()) && !value.includes(o)).slice(0, 6) : [];
  return <div className="flex flex-col gap-2"><div className="relative"><input value={t} onChange={(e) => setT(e.target.value)} placeholder={placeholder} className="w-full px-3.5 py-2.5 rounded bg-surface-card border border-warm-border" />
    {hits.length > 0 && <ul className="absolute z-10 mt-1 w-full bg-surface-card border border-warm-border rounded shadow-lg">{hits.map((h) => <li key={h}><button type="button" className="w-full text-left px-3 py-2 hover:bg-light-neutral" onClick={() => { onChange([...value, h]); setT(''); }}>{h}</button></li>)}</ul>}</div>
    <div className="flex flex-wrap gap-1.5">{value.map((v) => <Chip key={v} tone="orange" onClick={() => onChange(value.filter((x) => x !== v))}>{v} <Icon n="close" c="!text-[14px]" /></Chip>)}</div></div>;
}
