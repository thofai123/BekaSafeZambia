import React from "react";
import { View, Text, Pressable } from "react-native";
import { useRouter } from "expo-router";

// Quick-exit screen: looks like a plain weather app. Press and hold the temperature for 3 seconds to return.
import { BackHandler } from "react-native";
import { useNavigation } from "expo-router";
export default function Decoy() {
  const router = useRouter();
  const navigation = useNavigation();
  React.useEffect(() => {
    navigation.setOptions({ gestureEnabled: false });
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { BackHandler.exitApp(); return true; });
    return () => sub.remove();
  }, [navigation]);
  return (
    <View style={{ flex: 1, backgroundColor: "#1e3a5f", alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#cbd5e1", fontSize: 18 }}>Lusaka</Text>
      <Pressable delayLongPress={3000} onLongPress={() => router.replace("/(tabs)")}>
        <Text style={{ color: "#fff", fontSize: 88, fontWeight: "200" }}>27°</Text>
      </Pressable>
      <Text style={{ color: "#cbd5e1", fontSize: 18 }}>Partly cloudy</Text>
      <Text style={{ color: "#94a3b8", marginTop: 24 }}>H 31°  L 17°</Text>
    </View>
  );
}
