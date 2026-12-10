import React, { useEffect, useState } from "react";
import { Image } from "react-native";
import { signedFileUrl } from "./api";
import { Text } from "./ui";

export default function CasePhoto({ file }) {
  const [uri, setUri] = useState(null);
  useEffect(() => {
    let active = true;
    signedFileUrl(file).then(url => { if (active) setUri(url); }).catch(() => { if (active) setUri(false); });
    return () => { active = false; };
  }, [file]);
  if (!uri) return <Text>{uri === false ? "Photo unavailable" : "Loading photo…"}</Text>;
  return <Image accessibilityLabel="Case attachment" source={{ uri }} onError={() => setUri(false)}
    resizeMode="contain" style={{ width: 200, height: 200, marginVertical: 6 }} />;
}
