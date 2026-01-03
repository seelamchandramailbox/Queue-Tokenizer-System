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
  Modal,
  TextInput
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { useSocket } from '../../contexts/SocketContext';
import { apiCall } from '../../utils/api';

interface Trade {
  trade_id: string;
  token_id: string;
  seller_id: string;
  buyer_id?: string;
  price: number;
  status: string;
  timestamp: string;
}

interface Token {
  token_id: string;
  position: number;
  state: string;
}

export default function MarketplaceScreen() {
  const { sessionToken, user } = useAuth();
  const { socket } = useSocket();
  const [listings, setListings] = useState<Trade[]>([]);
  const [myTokens, setMyTokens] = useState<Token[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showListModal, setShowListModal] = useState(false);
  const [selectedToken, setSelectedToken] = useState<Token | null>(null);
  const [listPrice, setListPrice] = useState('');

  useEffect(() => {
    loadData();

    // Listen for real-time updates
    if (socket) {
      socket.on('trade_listed', handleTradeUpdate);
      socket.on('trade_completed', handleTradeUpdate);
      
      return () => {
        socket.off('trade_listed', handleTradeUpdate);
        socket.off('trade_completed', handleTradeUpdate);
      };
    }
  }, [socket]);

  const handleTradeUpdate = () => {
    loadData();
  };

  const loadData = async () => {
    try {
      const [listingsData, tokensData] = await Promise.all([
        apiCall('/api/marketplace/listings', sessionToken),
        apiCall('/api/tokens', sessionToken),
      ]);
      setListings(listingsData);
      setMyTokens(tokensData.filter((t: Token) => t.state === 'active'));
    } catch (error: any) {
      console.error('Error loading data:', error);
      Alert.alert('Error', error.message || 'Failed to load marketplace');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const listToken = async () => {
    if (!selectedToken || !listPrice) {
      Alert.alert('Error', 'Please enter a price');
      return;
    }

    const price = parseFloat(listPrice);
    if (isNaN(price) || price < 5 || price > 50) {
      Alert.alert('Error', 'Price must be between $5 and $50');
      return;
    }

    try {
      await apiCall('/api/marketplace/list', sessionToken, {
        method: 'POST',
        body: {
          token_id: selectedToken.token_id,
          price: price,
        },
      });
      setShowListModal(false);
      setSelectedToken(null);
      setListPrice('');
      Alert.alert('Success', 'Token listed successfully');
      loadData();
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to list token');
    }
  };

  const buyToken = async (trade: Trade) => {
    Alert.alert(
      'Buy Token',
      `Purchase this token for $${trade.price.toFixed(2)}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Buy',
          onPress: async () => {
            try {
              await apiCall('/api/marketplace/buy', sessionToken, {
                method: 'POST',
                body: { trade_id: trade.trade_id },
              });
              Alert.alert('Success', 'Purchase successful! Check My Tokens.');
              loadData();
            } catch (error: any) {
              Alert.alert('Error', error.message || 'Failed to purchase token');
            }
          },
        },
      ]
    );
  };

  const cancelListing = async (tradeId: string) => {
    Alert.alert(
      'Cancel Listing',
      'Are you sure you want to cancel this listing?',
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes',
          onPress: async () => {
            try {
              await apiCall(`/api/marketplace/${tradeId}`, sessionToken, {
                method: 'DELETE',
              });
              Alert.alert('Success', 'Listing cancelled');
              loadData();
            } catch (error: any) {
              Alert.alert('Error', error.message || 'Failed to cancel listing');
            }
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#6366F1" />
      </View>
    );
  }

  const myListings = listings.filter(l => l.seller_id === user?.user_id);
  const availableListings = listings.filter(l => l.seller_id !== user?.user_id);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Marketplace</Text>
        <TouchableOpacity
          style={styles.listButton}
          onPress={() => setShowListModal(true)}
          disabled={myTokens.length === 0}
        >
          <Ionicons name="add" size={20} color="#FFF" />
          <Text style={styles.listButtonText}>List Token</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#6366F1" />
        }
      >
        {myListings.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>My Listings</Text>
            {myListings.map((listing) => (
              <View key={listing.trade_id} style={styles.listingCard}>
                <View style={styles.listingHeader}>
                  <View style={styles.priceTag}>
                    <Text style={styles.priceText}>${listing.price.toFixed(2)}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.cancelButton}
                    onPress={() => cancelListing(listing.trade_id)}
                  >
                    <Text style={styles.cancelButtonText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.listingDetails}>
                  <View style={styles.detailRow}>
                    <Ionicons name="ticket-outline" size={18} color="#94A3B8" />
                    <Text style={styles.detailText}>Token: {listing.token_id.slice(0, 12)}...</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Ionicons name="calendar-outline" size={18} color="#94A3B8" />
                    <Text style={styles.detailText}>
                      Listed {new Date(listing.timestamp).toLocaleDateString()}
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Available Listings</Text>
          {availableListings.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="storefront-outline" size={64} color="#475569" />
              <Text style={styles.emptyText}>No listings available</Text>
              <Text style={styles.emptySubtext}>Check back later</Text>
            </View>
          ) : (
            availableListings.map((listing) => (
              <View key={listing.trade_id} style={styles.listingCard}>
                <View style={styles.listingHeader}>
                  <View style={styles.priceTag}>
                    <Text style={styles.priceText}>${listing.price.toFixed(2)}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.buyButton}
                    onPress={() => buyToken(listing)}
                  >
                    <Text style={styles.buyButtonText}>Buy Now</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.listingDetails}>
                  <View style={styles.detailRow}>
                    <Ionicons name="ticket-outline" size={18} color="#94A3B8" />
                    <Text style={styles.detailText}>Token: {listing.token_id.slice(0, 12)}...</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Ionicons name="person-outline" size={18} color="#94A3B8" />
                    <Text style={styles.detailText}>Seller: {listing.seller_id.slice(0, 12)}...</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Ionicons name="calendar-outline" size={18} color="#94A3B8" />
                    <Text style={styles.detailText}>
                      Listed {new Date(listing.timestamp).toLocaleDateString()}
                    </Text>
                  </View>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* List Token Modal */}
      <Modal
        visible={showListModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowListModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>List Token for Sale</Text>
              <TouchableOpacity onPress={() => setShowListModal(false)}>
                <Ionicons name="close" size={24} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalLabel}>Select Token</Text>
            <ScrollView style={styles.tokenList}>
              {myTokens.map((token) => (
                <TouchableOpacity
                  key={token.token_id}
                  style={[
                    styles.tokenOption,
                    selectedToken?.token_id === token.token_id && styles.tokenOptionSelected,
                  ]}
                  onPress={() => setSelectedToken(token)}
                >
                  <Text style={styles.tokenOptionText}>Position #{token.position}</Text>
                  {selectedToken?.token_id === token.token_id && (
                    <Ionicons name="checkmark-circle" size={20} color="#6366F1" />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={styles.modalLabel}>Price ($5 - $50)</Text>
            <TextInput
              style={styles.priceInput}
              placeholder="Enter price"
              placeholderTextColor="#64748B"
              keyboardType="decimal-pad"
              value={listPrice}
              onChangeText={setListPrice}
            />

            <TouchableOpacity
              style={[
                styles.submitButton,
                (!selectedToken || !listPrice) && styles.submitButtonDisabled,
              ]}
              onPress={listToken}
              disabled={!selectedToken || !listPrice}
            >
              <Text style={styles.submitButtonText}>List Token</Text>
            </TouchableOpacity>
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    paddingTop: 60,
  },
  headerTitle: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFF',
  },
  listButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#6366F1',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  listButtonText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '600',
  },
  content: {
    flex: 1,
    paddingHorizontal: 20,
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
  listingCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  listingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  priceTag: {
    backgroundColor: '#6366F1',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  priceText: {
    color: '#FFF',
    fontSize: 20,
    fontWeight: 'bold',
  },
  buyButton: {
    backgroundColor: '#10B981',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  buyButtonText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '600',
  },
  cancelButton: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#EF4444',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  cancelButtonText: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '600',
  },
  listingDetails: {
    gap: 8,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailText: {
    fontSize: 14,
    color: '#94A3B8',
    marginLeft: 8,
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
  modalLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#E2E8F0',
    marginBottom: 8,
    marginTop: 16,
  },
  tokenList: {
    maxHeight: 200,
    marginBottom: 16,
  },
  tokenOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#334155',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  tokenOptionSelected: {
    backgroundColor: '#475569',
    borderWidth: 2,
    borderColor: '#6366F1',
  },
  tokenOptionText: {
    fontSize: 16,
    color: '#FFF',
  },
  priceInput: {
    backgroundColor: '#334155',
    color: '#FFF',
    padding: 12,
    borderRadius: 8,
    fontSize: 16,
    marginBottom: 24,
  },
  submitButton: {
    backgroundColor: '#6366F1',
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitButtonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
  },
});