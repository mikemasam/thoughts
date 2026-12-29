import { Button } from "@/components/form";
import { XIcon } from "@/lib/icons";
import { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
export default function PageLayout({
  children,
  title,
}: {
  children: any;
  title?: string;
}) {
  const dialogRef = useRef<any>(null);
  const navigate = useNavigate();

  useEffect(() => {
    dialogRef.current?.showModal();
    return () => dialogRef.current?.close();
  }, []);
  const handleCancel = (event: any) => {
    event.preventDefault();
    dialogRef.current?.close();
    navigate("/app");
  };
  return (
    <dialog
      ref={dialogRef}
      onCancel={handleCancel}
      className=" fixed inset-0 m-auto
      text-text
    md:min-w-[50vw]
    max-h-[90vh]
    md:max-w-[80vh]
    overflow-x-hidden
    p-2
    rounded-lg
    border border-border
    bg-surface
    shadow-xl
    backdrop:bg-black/50
    flex flex-col
    overflow-y-scroll
    "
    >
      <div className="flex flex-col min-h-0">
        <div className="flex items-center justify-between border-b border-border px-4 pb-3 mb-2">
          <h2 className="text-base font-semibold text-text">{title}</h2>
          <Button variant="icon" onClick={handleCancel}>
            <XIcon />
          </Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
