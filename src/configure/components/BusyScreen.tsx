import React from "react";
import { Box } from "ink";
import { LoadingRow, PanelHeader, PanelBody, PanelFooter } from "./Chrome.js";

type BusyScreenProps = {
  message: string;
};

export function BusyScreen({ message }: BusyScreenProps): React.JSX.Element {
  return (
    <PanelBody>
      <PanelHeader>Working</PanelHeader>
      <Box marginTop={1}>
        <LoadingRow message={message} />
      </Box>
      <PanelFooter>Ctrl+C Exit</PanelFooter>
    </PanelBody>
  );
}
