import { MeetingArchiveContent } from "@/pages/ArchiveManagementAttendancePL";

export default function MeetingArchive() {
  return (
    <MeetingArchiveContent
      source="parking_lot"
      title="Meeting Archive"
      description="Closed Parking Lot meetings, including attendance and meeting items."
      allowRevert={false}
    />
  );
}
