import React, { useState, useEffect } from 'react';
import { Alert, Button, Image, StyleSheet, Text, View, ActivityIndicator, ScrollView, Dimensions, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import * as FileSystem from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import MapView, { Marker, UrlTile } from 'react-native-maps';
import { decode } from 'base64-arraybuffer';
import { supabase } from '../../utils/supabase';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';

// Impor Redux Hooks & Actions (Modul 13)
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { incrementSuccess, incrementFailed } from '../../store/uploadSlice';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

type Coordinates = { latitude: number; longitude: number; };
const { height } = Dimensions.get('window');
const canRenderNativeMap =
  Platform.OS !== 'android' || Boolean(Constants.expoConfig?.extra?.googleMapsApiKeyConfigured);

async function sendPushNotification(expoPushToken: string, title: string, body: string) {
  const message = { to: expoPushToken, sound: 'default', title, body, data: { timestamp: Date.now() } };
  await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Accept-encoding': 'gzip, deflate', 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
  });
}

async function registerForPushNotificationsAsync() {
  let token;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 250, 250, 250], lightColor: '#FF231F7C',
    });
  }
  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') return;
  const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
  if (!projectId) return;
  try { token = (await Notifications.getExpoPushTokenAsync({ projectId })).data; } catch (e) { token = `${e}`; }
  return token;
}

export default function Index() {
  const [image, setImage] = useState<string | null>(null);
  const [location, setLocation] = useState<Coordinates | null>(null);
  const [loading, setLoading] = useState(false);
  const [expoPushToken, setExpoPushToken] = useState('');

  // Inisialisasi Redux (Modul 13)
  const dispatch = useAppDispatch();
  const { successCount, failedCount } = useAppSelector(state => state.upload);

  useEffect(() => {
    getLocation();
    registerForPushNotificationsAsync().then(token => setExpoPushToken(token ?? ''));
  }, []);

  const getLocation = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return Alert.alert('Izin Ditolak', 'Aplikasi butuh akses lokasi.');
    const loc = await Location.getCurrentPositionAsync({});
    setLocation({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
  };

  const handleMapPress = (e: any) => setLocation(e.nativeEvent.coordinate);
  const handleMarkerDragEnd = (e: any) => setLocation(e.nativeEvent.coordinate);

  const openCamera = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return Alert.alert('Izin Ditolak', 'Aplikasi butuh akses kamera.');
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.5 });
    if (!result.canceled) setImage(result.assets[0].uri);
  };

  const openGallery = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return Alert.alert('Izin Ditolak', 'Aplikasi butuh akses galeri.');
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.5 });
    if (!result.canceled) setImage(result.assets[0].uri);
  };

  const saveToLocalGallery = async () => {
    if (!image) return Alert.alert('Validasi Gagal', 'Tidak ada foto untuk disimpan.');
    try {
      const permission = await MediaLibrary.requestPermissionsAsync();
      if (!permission.granted) throw new Error('Izin akses galeri tidak diberikan.');
      await MediaLibrary.saveToLibraryAsync(image);
      Alert.alert('Sukses', 'Gambar berhasil disimpan ke Galeri.');
    } catch (error: any) { Alert.alert('Gagal', error.message); }
  };

  const uploadToSupabase = async () => {
    if (!image || !location) return Alert.alert('Validasi Gagal', 'Pastikan foto dan lokasi tersedia.');

    try {
      setLoading(true);
      const base64 = await FileSystem.readAsStringAsync(image, { encoding: 'base64' });
      const fileName = `photo-${Date.now()}.jpeg`;
      
      const { error: storageError } = await supabase.storage.from('camera').upload(fileName, decode(base64), { contentType: 'image/jpeg' });
      if (storageError) throw new Error(`Storage Error: ${storageError.message}`);

      const { data: publicUrlData } = supabase.storage.from('camera').getPublicUrl(fileName);
      const { error: dbError } = await supabase.from('photo').insert([{ latitude: String(location.latitude), longitude: String(location.longitude), image_url: publicUrlData.publicUrl }]);
      if (dbError) throw new Error(`Database Error: ${dbError.message}`);

      // Eksekusi Redux Success (Modul 13)
      dispatch(incrementSuccess());
      const currentSuccess = successCount + 1;

      if (expoPushToken) {
        await sendPushNotification(expoPushToken, "Data Transfer: Sent files", `${currentSuccess} successful, ${failedCount} unsuccessful. Lat: ${location.latitude.toFixed(4)}`);
      }
      Alert.alert('Operasi Berhasil', 'Data berhasil sinkronisasi.');

    } catch (error: any) {
      // Eksekusi Redux Failed (Modul 13)
      dispatch(incrementFailed());
      const currentFailed = failedCount + 1;

      if (expoPushToken) {
        await sendPushNotification(expoPushToken, "Data Transfer: Failed", `${successCount} successful, ${currentFailed} unsuccessful. Error: ${error.message}`);
      }
      Alert.alert('Interupsi Sistem', error.message);
    } finally {
      setLoading(false);
    }
  };

  const region = location ? { latitude: location.latitude, longitude: location.longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 } : undefined;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.mapContainer}>
        {location ? (
          canRenderNativeMap ? (
            <MapView style={styles.map} initialRegion={region} onPress={handleMapPress}>
              <UrlTile urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <Marker draggable coordinate={location} onDragEnd={handleMarkerDragEnd} title="Tangkapan" />
            </MapView>
          ) : (
            <View style={[styles.map, styles.center]}>
              <Text style={styles.mapFallbackTitle}>Google Maps API key belum terpasang</Text>
              <Text style={styles.mapFallbackText}>
                Lokasi tetap terbaca. Tambahkan key lalu rebuild development build untuk menampilkan peta.
              </Text>
            </View>
          )
        ) : (
          <View style={[styles.map, styles.center]}><ActivityIndicator size="large" color="#1f2937" /></View>
        )}
      </View>

      <View style={styles.infoBlock}>
        <Text style={styles.infoText}>Lat: {location?.latitude.toFixed(6) || '...'}</Text>
        <Text style={styles.infoText}>Lon: {location?.longitude.toFixed(6) || '...'}</Text>
        <View style={styles.statsContainer}>
            <Text style={styles.successText}>✅ Success: {successCount}</Text>
            <Text style={styles.failedText}>❌ Failed: {failedCount}</Text>
        </View>
      </View>

      {image ? <Image source={{ uri: image }} style={styles.imagePreview} /> : <View style={styles.imagePlaceholder}><Text style={{ color: '#9ca3af' }}>Pilih foto</Text></View>}

      <View style={styles.controlPanel}>
        <View style={styles.row}>
          <Button title="Buka Kamera" onPress={openCamera} />
          <Button title="Buka Galeri" onPress={openGallery} />
        </View>
        <View style={styles.actionButtons}>
          <Button title="Simpan ke Galeri" onPress={saveToLocalGallery} color="#10b981" />
        </View>
        <View style={styles.actionButtons}>
          {loading ? <ActivityIndicator size="large" color="#3b82f6" /> : <Button title="Unggah Data" onPress={uploadToSupabase} color="#3b82f6" />}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f7fb' },
  content: { padding: 16, alignItems: 'center', paddingBottom: 40 },
  mapContainer: { width: '100%', height: height * 0.35, borderRadius: 12, overflow: 'hidden', marginBottom: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  map: { width: '100%', height: '100%' },
  center: { justifyContent: 'center', alignItems: 'center', backgroundColor: '#e5e7eb' },
  mapFallbackTitle: { color: '#1f2937', fontWeight: '700', marginBottom: 6, textAlign: 'center' },
  mapFallbackText: { color: '#4b5563', paddingHorizontal: 18, textAlign: 'center' },
  infoBlock: { width: '100%', backgroundColor: '#ffffff', padding: 16, borderRadius: 8, alignItems: 'center', marginBottom: 16, elevation: 2 },
  infoText: { fontSize: 16, fontWeight: '600', color: '#374151' },
  statsContainer: { flexDirection: 'row', gap: 16, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderColor: '#e5e7eb' },
  successText: { color: '#10b981', fontWeight: 'bold' },
  failedText: { color: '#ef4444', fontWeight: 'bold' },
  imagePreview: { width: '100%', height: 250, borderRadius: 12, marginBottom: 16 },
  imagePlaceholder: { width: '100%', height: 200, borderRadius: 12, backgroundColor: '#e5e7eb', justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  controlPanel: { width: '100%', gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-around', width: '100%', marginBottom: 8 },
  actionButtons: { width: '100%', marginVertical: 4 }
});
