type AdminPageHeaderProps = {
  title: string;
  /** 所屬的側欄分組。 */
  section?: "工作台" | "系統管理";
  description?: string;
  actions?: React.ReactNode;
};

/** 顯示後台頁面的所屬分組、標題、說明與主要操作。 */
export function AdminPageHeader({ title, section = "工作台", description, actions }: AdminPageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 border-b border-line pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-xs text-base-300">{section}</p>
        <h1 className="mt-1 text-2xl font-semibold text-primary">{title}</h1>
        {description ? <p className="mt-1 text-sm text-base-300">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
