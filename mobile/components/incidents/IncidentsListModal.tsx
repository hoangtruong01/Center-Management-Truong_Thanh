import { Modal } from "react-native";
import { useMyIncidents } from "@/lib/incidents/use-my-incidents";
import { MyIncidents } from "./MyIncidents";

interface Props {
  visible: boolean;
  onClose: () => void;
}

export function IncidentsListModal({ visible, onClose }: Props) {
  // Kept outside the sheet so the chosen filter stays after closing it
  const data = useMyIncidents(visible);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <MyIncidents data={data} onBack={onClose} isScreen={false} />
    </Modal>
  );
}
