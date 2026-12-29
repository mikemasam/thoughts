import QueryLayout from "./../../components/query.layout";
import QueryTabs from "./../../components/tabs/QueryTabs";
import { useQueryManagerState } from "./../../state/ctx";
import { useEffect } from "react";

export default function QueryScreen() {
  const appState = useQueryManagerState();
  useEffect(() => {
    appState.load();
  }, [useQueryManagerState]);
  return (
    <QueryLayout>
      <QueryTabs />
    </QueryLayout>
  );
}
