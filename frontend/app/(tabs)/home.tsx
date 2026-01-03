import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  RefreshControl
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { apiCall } from '../../utils/api';
import { useRouter } from 'expo-router';

interface Venue {
  venue_id: string;
  name: string;
  description: string;
  capacity: number;
  operating_hours: string;
}

interface Queue {
  queue_id: string;
  venue_id: string;
  queue_type: string;
  active_tokens: number;
  status: string;
}

export default function HomeScreen() {
  const { sessionToken, user } = useAuth();
  const router = useRouter();
  const [venues, setVenues] = useState<Venue[]>([]);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateVenue, setShowCreateVenue] = useState(false);
  const [newVenue, setNewVenue] = useState({
    name: '',
    description: '',
    capacity: '100',
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [venuesData, queuesData] = await Promise.all([
        apiCall('/api/venues', sessionToken),
        apiCall('/api/queues', sessionToken),
      ]);
      setVenues(venuesData);
      setQueues(queuesData);
    } catch (error: any) {
      console.error('Error loading data:', error);
      Alert.alert('Error', error.message || 'Failed to load venues');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const createVenue = async () => {
    if (!newVenue.name || !newVenue.description) {
      Alert.alert('Error', 'Please fill in all fields');
      return;
    }

    try {
      await apiCall('/api/venues', sessionToken, {
        method: 'POST',
        body: {
          name: newVenue.name,
          description: newVenue.description,
          capacity: parseInt(newVenue.capacity),
        },
      });
      setShowCreateVenue(false);
      setNewVenue({ name: '', description: '', capacity: '100' });
      Alert.alert('Success', 'Venue created successfully');
      loadData();
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to create venue');
    }
  };

  const joinQueue = async (venue: Venue) => {
    try {
      // Find or create queue for this venue
      let queue = queues.find(q => q.venue_id === venue.venue_id && q.status === 'active');
      
      if (!queue) {
        // Create queue
        queue = await apiCall('/api/queues', sessionToken, {
          method: 'POST',
          body: { venue_id: venue.venue_id, queue_type: 'general' },
        });
      }

      // Create token
      await apiCall('/api/tokens', sessionToken, {
        method: 'POST',
        body: {
          queue_id: queue.queue_id,
          venue_id: venue.venue_id,
        },
      });

      Alert.alert('Success', 'You have joined the queue!', [
        { text: 'OK', onPress: () => router.push('/(tabs)/tokens') },
      ]);
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to join queue');
    }
  };

  const filteredVenues = venues.filter(venue =>
    venue.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    venue.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (loading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#6366F1" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.greeting}>Hello, {user?.name?.split(' ')[0] || 'there'}!</Text>
          <Text style={styles.subGreeting}>Find a venue to join</Text>
        </View>
        <TouchableOpacity
          style={styles.addButton}
          onPress={() => setShowCreateVenue(!showCreateVenue)}
        >
          <Ionicons name="add" size={24} color="#FFF" />
        </TouchableOpacity>
      </View>

      {showCreateVenue && (
        <View style={styles.createForm}>
          <Text style={styles.formTitle}>Create New Venue</Text>
          <TextInput
            style={styles.input}
            placeholder="Venue Name"
            placeholderTextColor="#64748B"
            value={newVenue.name}
            onChangeText={(text) => setNewVenue({ ...newVenue, name: text })}
          />
          <TextInput
            style={styles.input}
            placeholder="Description"
            placeholderTextColor="#64748B"
            value={newVenue.description}
            onChangeText={(text) => setNewVenue({ ...newVenue, description: text })}
          />
          <TextInput
            style={styles.input}
            placeholder="Capacity"
            placeholderTextColor="#64748B"
            keyboardType="numeric"
            value={newVenue.capacity}
            onChangeText={(text) => setNewVenue({ ...newVenue, capacity: text })}
          />
          <TouchableOpacity style={styles.createButton} onPress={createVenue}>
            <Text style={styles.createButtonText}>Create Venue</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.searchContainer}>
        <Ionicons name="search" size={20} color="#64748B" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search venues..."
          placeholderTextColor="#64748B"
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      <ScrollView
        style={styles.venuesList}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#6366F1" />
        }
      >
        {filteredVenues.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="business-outline" size={64} color="#475569" />
            <Text style={styles.emptyText}>No venues found</Text>
            <Text style={styles.emptySubtext}>Create a venue to get started</Text>
          </View>
        ) : (
          filteredVenues.map((venue) => {
            const venueQueue = queues.find(q => q.venue_id === venue.venue_id && q.status === 'active');
            return (
              <View key={venue.venue_id} style={styles.venueCard}>
                <View style={styles.venueHeader}>
                  <View style={styles.venueIcon}>
                    <Ionicons name="business" size={24} color="#6366F1" />
                  </View>
                  <View style={styles.venueInfo}>
                    <Text style={styles.venueName}>{venue.name}</Text>
                    <Text style={styles.venueDescription}>{venue.description}</Text>
                  </View>
                </View>
                
                <View style={styles.venueDetails}>
                  <View style={styles.detailItem}>
                    <Ionicons name="time-outline" size={16} color="#94A3B8" />
                    <Text style={styles.detailText}>{venue.operating_hours}</Text>
                  </View>
                  <View style={styles.detailItem}>
                    <Ionicons name="people-outline" size={16} color="#94A3B8" />
                    <Text style={styles.detailText}>
                      {venueQueue ? `${venueQueue.active_tokens} in queue` : 'No queue'}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.joinButton}
                  onPress={() => joinQueue(venue)}
                >
                  <Text style={styles.joinButtonText}>Join Queue</Text>
                  <Ionicons name="arrow-forward" size={16} color="#FFF" />
                </TouchableOpacity>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
    paddingTop: 50,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
  },
  greeting: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#FFF',
  },
  subGreeting: {
    fontSize: 14,
    color: '#94A3B8',
    marginTop: 4,
  },
  addButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#6366F1',
    justifyContent: 'center',
    alignItems: 'center',
  },
  createForm: {
    backgroundColor: '#1E293B',
    margin: 20,
    marginTop: 0,
    padding: 16,
    borderRadius: 12,
  },
  formTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFF',
    marginBottom: 12,
  },
  input: {
    backgroundColor: '#334155',
    color: '#FFF',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
    fontSize: 16,
  },
  createButton: {
    backgroundColor: '#6366F1',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  createButtonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    marginHorizontal: 20,
    marginBottom: 16,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    color: '#FFF',
    paddingVertical: 12,
    fontSize: 16,
  },
  venuesList: {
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
  venueCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },
  venueHeader: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  venueIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  venueInfo: {
    flex: 1,
  },
  venueName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFF',
    marginBottom: 4,
  },
  venueDescription: {
    fontSize: 14,
    color: '#94A3B8',
  },
  venueDetails: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 16,
  },
  detailText: {
    fontSize: 14,
    color: '#94A3B8',
    marginLeft: 4,
  },
  joinButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#6366F1',
    paddingVertical: 12,
    borderRadius: 8,
  },
  joinButtonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
    marginRight: 8,
  },
});