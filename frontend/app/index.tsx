import React, { useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Image } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { Ionicons } from '@expo/vector-icons';

export default function Index() {
  const { user, loading, login } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) {
      router.replace('/(tabs)/home');
    }
  }, [user, loading]);

  if (loading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#6366F1" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <View style={styles.iconContainer}>
          <Ionicons name="ticket" size={80} color="#6366F1" />
        </View>
        
        <Text style={styles.title}>Queue Tokenizer</Text>
        <Text style={styles.subtitle}>Digital Queue Management System</Text>
        
        <View style={styles.features}>
          <View style={styles.feature}>
            <Ionicons name="timer-outline" size={24} color="#6366F1" />
            <Text style={styles.featureText}>Real-time Queue Tracking</Text>
          </View>
          
          <View style={styles.feature}>
            <Ionicons name="swap-horizontal-outline" size={24} color="#6366F1" />
            <Text style={styles.featureText}>Transfer & Share Tokens</Text>
          </View>
          
          <View style={styles.feature}>
            <Ionicons name="storefront-outline" size={24} color="#6366F1" />
            <Text style={styles.featureText}>Marketplace Trading</Text>
          </View>
        </View>
        
        <TouchableOpacity 
          style={styles.loginButton}
          onPress={login}
        >
          <Ionicons name="logo-google" size={20} color="#FFF" style={{ marginRight: 8 }} />
          <Text style={styles.loginButtonText}>Sign in with Google</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  iconContainer: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#1E293B',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFF',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#94A3B8',
    marginBottom: 48,
  },
  features: {
    width: '100%',
    marginBottom: 48,
  },
  feature: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: '#1E293B',
    borderRadius: 12,
  },
  featureText: {
    fontSize: 16,
    color: '#E2E8F0',
    marginLeft: 12,
  },
  loginButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#6366F1',
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 12,
    width: '100%',
    maxWidth: 320,
  },
  loginButtonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
  },
});