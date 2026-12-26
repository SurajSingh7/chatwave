// Placeholder for workspace tabs that later phases fill in
export default function ComingSoon({ Icon, title, text }) {
  return (
    <div className="grid min-h-[60dvh] place-items-center px-4 text-center">
      <div>
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-brand-100 text-brand-700">
          <Icon size={30} />
        </span>
        <p className="mt-4 text-lg font-semibold">{title}</p>
        <p className="mt-1 text-sm text-zinc-500">{text}</p>
      </div>
    </div>
  );
}
