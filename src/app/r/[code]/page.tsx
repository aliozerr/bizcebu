import RoomEntryScreen from "@/components/gece-seansi/RoomEntryScreen";

export default async function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const normalizedCode = code.toUpperCase();

  return <RoomEntryScreen key={normalizedCode} code={normalizedCode} />;
}
