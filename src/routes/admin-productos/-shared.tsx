export type AdminProduct = {
  id: string;
  name: string;
  sku: string;
  image_url: string | null;
  is_active?: boolean;
};

export function CenteredMessage({ message }: { message: string }) {
  return (
    <div className="flex min-h-52 items-center justify-center text-sm text-black/50">{message}</div>
  );
}
