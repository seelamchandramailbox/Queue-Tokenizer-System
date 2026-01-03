import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Modal
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { useAuth } from '../../contexts/AuthContext';
import { useSocket } from '../../contexts/SocketContext';
import { apiCall } from '../../utils/api';

interface Token {
  token_id: string;
  queue_id: string;
  venue_id: string;
  user_id: string;
  position: number;
  qr_data: string;
  state: string;
  estimated_wait: number;
  timestamp: string;
}

export default function TokensScreen() {
  const { sessionToken } = useAuth();
  const { socket } = useSocket();
  const [tokens, setTokens] = useState<Token[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedToken, setSelectedToken] = useState<Token | null>(null);
  const [showQR, setShowQR] = useState(false);

  useEffect(() => {
    loadTokens();

    // Listen for real-time updates
    if (socket) {
      socket.on('token_created', handleTokenUpdate);
      socket.on('token_cancelled', handleTokenUpdate);
      socket.on('transfer_completed', handleTokenUpdate);
      
      return () => {
        socket.off('token_created', handleTokenUpdate);
        socket.off('token_cancelled', handleTokenUpdate);
        socket.off('transfer_completed', handleTokenUpdate);
      };
    }
  }, [socket]);

  const handleTokenUpdate = () => {
    loadTokens();
  };

  const loadTokens = async () => {
    try {
      const data = await apiCall('/api/tokens', sessionToken);
      setTokens(data);
    } catch (error: any) {
      console.error('Error loading tokens:', error);
      Alert.alert('Error', error.message || 'Failed to load tokens');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadTokens();
  };

  const cancelToken = async (tokenId: string) => {
    Alert.alert(
      'Cancel Token',
      'Are you sure you want to forfeit this queue position?',
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiCall(`/api/tokens/${tokenId}`, sessionToken, {
                method: 'DELETE',
              });
              Alert.alert('Success', 'Token cancelled successfully');
              loadTokens();
            } catch (error: any) {
              Alert.alert('Error', error.message || 'Failed to cancel token');
            }
          },
        },
      ]
    );
  };

  const getStateColor = (state: string) => {
    switch (state) {
      case 'active':
        return '#10B981';
      case 'called':
        return '#F59E0B';
      case 'listed':
        return '#3B82F6';
      case 'transferred':
        return '#8B5CF6';
      default:
        return '#6B7280';
    }
  };

  const getStateLabel = (state: string) => {
    return state.charAt(0).toUpperCase() + state.slice(1);
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#6366F1" />
      </View>
    );
  }

  const activeTokens = tokens.filter(t => t.state === 'active' || t.state === 'called' || t.state === 'listed');
  const pastTokens = tokens.filter(t => !['active', 'called', 'listed'].includes(t.state));

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Tokens</Text>
      </View>

      <ScrollView
        style={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#6366F1" />
        }
      >
        {activeTokens.length === 0 && pastTokens.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="ticket-outline" size={64} color="#475569" />
            <Text style={styles.emptyText}>No tokens yet</Text>
            <Text style={styles.emptySubtext}>Join a queue to get started</Text>
          </View>
        ) : (
          <>
            {activeTokens.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Active Tokens</Text>
                {activeTokens.map((token) => (
                  <View key={token.token_id} style={styles.tokenCard}>
                    <View style={styles.tokenHeader}>
                      <View style={styles.tokenPosition}>
                        <Text style={styles.positionNumber}>#{token.position}</Text>
                        <Text style={styles.positionLabel}>Position</Text>
                      </View>
                      <View style={[styles.stateBadge, { backgroundColor: getStateColor(token.state) }]}>
                        <Text style={styles.stateText}>{getStateLabel(token.state)}</Text>
                      </View>
                    </View>

                    <View style={styles.tokenDetails}>
                      <View style={styles.detailRow}>
                        <Ionicons name="time-outline" size={18} color="#94A3B8" />
                        <Text style={styles.detailText}>~{token.estimated_wait} min wait</Text>
                      </View>
                      <View style={styles.detailRow}>
                        <Ionicons name="calendar-outline" size={18} color="#94A3B8" />
                        <Text style={styles.detailText}>
                          {new Date(token.timestamp).toLocaleString()}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.tokenActions}>
                      <TouchableOpacity
                        style={styles.actionButton}
                        onPress={() => {
                          setSelectedToken(token);
                          setShowQR(true);
                        }}
                      >
                        <Ionicons name="qr-code" size={20} color="#6366F1" />
                        <Text style={styles.actionButtonText}>QR Code</Text>
                      </TouchableOpacity>

                      {token.state === 'active' && (
                        <TouchableOpacity
                          style={[styles.actionButton, styles.cancelButton]}
                          onPress={() => cancelToken(token.token_id)}
                        >
                          <Ionicons name="close-circle" size={20} color="#EF4444" />
                          <Text style={[styles.actionButtonText, { color: '#EF4444' }]}>Cancel</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}

            {pastTokens.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Past Tokens</Text>
                {pastTokens.map((token) => (
                  <View key={token.token_id} style={[styles.tokenCard, styles.pastTokenCard]}>
                    <View style={styles.tokenHeader}>
                      <Text style={styles.pastTokenText}>Position #{token.position}</Text>
                      <View style={[styles.stateBadge, { backgroundColor: getStateColor(token.state) }]}>
                        <Text style={styles.stateText}>{getStateLabel(token.state)}</Text>
                      </View>
                    </View>
                    <Text style={styles.pastTokenDate}>
                      {new Date(token.timestamp).toLocaleDateString()}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* QR Code Modal */}
      <Modal
        visible={showQR}
        transparent
        animationType="fade"
        onRequestClose={() => setShowQR(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Token QR Code</Text>
              <TouchableOpacity onPress={() => setShowQR(false)}>
                <Ionicons name="close" size={24} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {selectedToken && (
              <View style={styles.qrContainer}>
                <QRCode
                  value={selectedToken.qr_data}
                  size={200}
                  backgroundColor="white"
                  color="black"
                />
                <Text style={styles.qrText}>Position #{selectedToken.position}</Text>
                <Text style={styles.qrSubtext}>{selectedToken.token_id}</Text>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  header: {
    padding: 20,
    paddingTop: 60,
  },
  headerTitle: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFF',
  },
  content: {
    flex: 1,
    paddingHorizontal: 20,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#64748B',
    marginTop: 8,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFF',
    marginBottom: 12,
  },
  tokenCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  pastTokenCard: {
    opacity: 0.7,
  },
  tokenHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  tokenPosition: {
    alignItems: 'center',
  },
  positionNumber: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#6366F1',
  },
  positionLabel: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 4,
  },
  stateBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  stateText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
  },
  tokenDetails: {
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  detailText: {
    fontSize: 14,
    color: '#94A3B8',
    marginLeft: 8,
  },
  tokenActions: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#334155',
    paddingVertical: 12,
    borderRadius: 8,
    gap: 8,
  },
  cancelButton: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  actionButtonText: {
    color: '#6366F1',
    fontSize: 14,
    fontWeight: '600',
  },
  pastTokenText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#94A3B8',
  },
  pastTokenDate: {
    fontSize: 14,
    color: '#64748B',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 24,
    width: '85%',
    maxWidth: 400,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFF',
  },
  qrContainer: {
    alignItems: 'center',
  },
  qrText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFF',
    marginTop: 16,
  },
  qrSubtext: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 8,
  },
});