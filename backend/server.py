from fastapi import FastAPI, APIRouter, HTTPException, Depends, Header, Request, Response
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
import uuid
from datetime import datetime, timezone, timedelta
import socketio
import httpx

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create Socket.IO server
sio = socketio.AsyncServer(
    async_mode='asgi',
    cors_allowed_origins='*',
    logger=True,
    engineio_logger=True
)

# Create the main app
app = FastAPI()

# Create Socket.IO ASGI app
socket_app = socketio.ASGIApp(sio, app)

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# ==================== Pydantic Models ====================

class User(BaseModel):
    user_id: str
    email: str
    name: str
    picture: Optional[str] = None
    reputation: int = 100
    linked_accounts: List[str] = []
    penalty_history: List[Dict[str, Any]] = []
    created_at: datetime

class SessionDataResponse(BaseModel):
    id: str
    email: str
    name: str
    picture: Optional[str] = None
    session_token: str

class Venue(BaseModel):
    venue_id: str
    name: str
    description: str
    capacity: int
    rules: Dict[str, Any] = {}
    price_config: Dict[str, Any] = {"min_price": 5, "max_price": 50}
    operating_hours: str = "9:00 AM - 10:00 PM"
    created_at: datetime

class VenueCreate(BaseModel):
    name: str
    description: str
    capacity: int
    operating_hours: Optional[str] = "9:00 AM - 10:00 PM"

class Queue(BaseModel):
    queue_id: str
    venue_id: str
    queue_type: str = "general"
    active_tokens: int = 0
    status: str = "active"
    created_at: datetime

class QueueCreate(BaseModel):
    venue_id: str
    queue_type: Optional[str] = "general"

class Token(BaseModel):
    token_id: str
    queue_id: str
    venue_id: str
    user_id: str
    position: int
    qr_data: str
    state: str = "active"
    estimated_wait: int = 0
    timestamp: datetime
    expires_at: datetime

class TokenCreate(BaseModel):
    queue_id: str
    venue_id: str

class Transfer(BaseModel):
    transfer_id: str
    token_id: str
    from_user_id: str
    to_user_id: str
    status: str = "pending"
    reason: Optional[str] = None
    timestamp: datetime

class TransferCreate(BaseModel):
    token_id: str
    to_user_id: str
    reason: Optional[str] = None

class Trade(BaseModel):
    trade_id: str
    token_id: str
    seller_id: str
    buyer_id: Optional[str] = None
    price: float
    status: str = "listed"
    timestamp: datetime

class TradeCreate(BaseModel):
    token_id: str
    price: float

class TradeBuy(BaseModel):
    trade_id: str

class Group(BaseModel):
    group_id: str
    name: str
    member_ids: List[str]
    created_by: str
    created_at: datetime

class GroupCreate(BaseModel):
    name: str
    member_ids: List[str]

# ==================== Authentication ====================

async def get_current_user(authorization: Optional[str] = Header(None)) -> Optional[User]:
    """Get current user from session token in Authorization header"""
    if not authorization:
        return None
    
    # Extract token from "Bearer <token>" format
    token = authorization.replace("Bearer ", "").strip()
    
    # Find session in database
    session = await db.user_sessions.find_one(
        {"session_token": token}, 
        {"_id": 0}
    )
    
    if not session:
        return None
    
    # Check if session is expired
    expires_at = session.get("expires_at")
    if expires_at:
        # Normalize to UTC if naive
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at < datetime.now(timezone.utc):
            return None
    
    # Get user data
    user_doc = await db.users.find_one(
        {"user_id": session["user_id"]}, 
        {"_id": 0}
    )
    
    if user_doc:
        return User(**user_doc)
    return None

async def require_auth(authorization: Optional[str] = Header(None)) -> User:
    """Require authentication, raise 401 if not authenticated"""
    user = await get_current_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Unauthorized")
    return user

@api_router.post("/auth/session")
async def create_session(session_id: str = Header(..., alias="X-Session-ID")):
    """Exchange session_id for session data and create user session"""
    try:
        # Call Emergent Auth API to get user data
        async with httpx.AsyncClient() as client:
            response = await client.get(
                "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
                headers={"X-Session-ID": session_id},
                timeout=10.0
            )
            response.raise_for_status()
            user_data = response.json()
        
        # Check if user already exists
        existing_user = await db.users.find_one(
            {"email": user_data["email"]},
            {"_id": 0}
        )
        
        if existing_user:
            user_id = existing_user["user_id"]
        else:
            # Create new user
            user_id = f"user_{uuid.uuid4().hex[:12]}"
            new_user = {
                "user_id": user_id,
                "email": user_data["email"],
                "name": user_data["name"],
                "picture": user_data.get("picture"),
                "reputation": 100,
                "linked_accounts": [],
                "penalty_history": [],
                "created_at": datetime.now(timezone.utc)
            }
            await db.users.insert_one(new_user)
        
        # Create session
        session_token = user_data["session_token"]
        expires_at = datetime.now(timezone.utc) + timedelta(days=7)
        
        await db.user_sessions.insert_one({
            "user_id": user_id,
            "session_token": session_token,
            "expires_at": expires_at,
            "created_at": datetime.now(timezone.utc)
        })
        
        return SessionDataResponse(**user_data)
        
    except httpx.HTTPError as e:
        logger.error(f"Failed to exchange session_id: {e}")
        raise HTTPException(status_code=400, detail="Invalid session_id")

@api_router.get("/auth/me")
async def get_me(current_user: User = Depends(require_auth)):
    """Get current authenticated user"""
    return current_user

@api_router.post("/auth/logout")
async def logout(authorization: Optional[str] = Header(None)):
    """Logout user by deleting session"""
    if not authorization:
        return {"message": "No session to logout"}
    
    token = authorization.replace("Bearer ", "").strip()
    await db.user_sessions.delete_one({"session_token": token})
    return {"message": "Logged out successfully"}

# ==================== Venue Endpoints ====================

@api_router.post("/venues", response_model=Venue)
async def create_venue(venue: VenueCreate, current_user: User = Depends(require_auth)):
    """Create a new venue"""
    venue_id = f"venue_{uuid.uuid4().hex[:12]}"
    venue_data = {
        "venue_id": venue_id,
        "name": venue.name,
        "description": venue.description,
        "capacity": venue.capacity,
        "rules": {
            "transfer_limit": 3,
            "transfer_cooldown_minutes": 10,
            "max_tokens_per_user": 5
        },
        "price_config": {"min_price": 5, "max_price": 50},
        "operating_hours": venue.operating_hours,
        "created_at": datetime.now(timezone.utc)
    }
    await db.venues.insert_one(venue_data)
    return Venue(**venue_data)

@api_router.get("/venues", response_model=List[Venue])
async def get_venues(current_user: User = Depends(require_auth)):
    """Get all venues"""
    venues = await db.venues.find({}, {"_id": 0}).to_list(100)
    return [Venue(**v) for v in venues]

@api_router.get("/venues/{venue_id}", response_model=Venue)
async def get_venue(venue_id: str, current_user: User = Depends(require_auth)):
    """Get venue by ID"""
    venue = await db.venues.find_one({"venue_id": venue_id}, {"_id": 0})
    if not venue:
        raise HTTPException(status_code=404, detail="Venue not found")
    return Venue(**venue)

# ==================== Queue Endpoints ====================

@api_router.post("/queues", response_model=Queue)
async def create_queue(queue: QueueCreate, current_user: User = Depends(require_auth)):
    """Create a new queue for a venue"""
    queue_id = f"queue_{uuid.uuid4().hex[:12]}"
    queue_data = {
        "queue_id": queue_id,
        "venue_id": queue.venue_id,
        "queue_type": queue.queue_type,
        "active_tokens": 0,
        "status": "active",
        "created_at": datetime.now(timezone.utc)
    }
    await db.queues.insert_one(queue_data)
    return Queue(**queue_data)

@api_router.get("/queues", response_model=List[Queue])
async def get_queues(venue_id: Optional[str] = None, current_user: User = Depends(require_auth)):
    """Get all queues, optionally filtered by venue"""
    query = {"venue_id": venue_id} if venue_id else {}
    queues = await db.queues.find(query, {"_id": 0}).to_list(100)
    return [Queue(**q) for q in queues]

# ==================== Token Endpoints ====================

@api_router.post("/tokens", response_model=Token)
async def create_token(token_create: TokenCreate, current_user: User = Depends(require_auth)):
    """Join queue and create a token"""
    # Get queue info
    queue = await db.queues.find_one({"queue_id": token_create.queue_id}, {"_id": 0})
    if not queue:
        raise HTTPException(status_code=404, detail="Queue not found")
    
    # Check if user already has token in this queue
    existing = await db.tokens.find_one({
        "queue_id": token_create.queue_id,
        "user_id": current_user.user_id,
        "state": {"$in": ["active", "called"]}
    }, {"_id": 0})
    
    if existing:
        raise HTTPException(status_code=400, detail="You already have an active token in this queue")
    
    # Get current position (last position + 1)
    last_token = await db.tokens.find_one(
        {"queue_id": token_create.queue_id},
        {"_id": 0},
        sort=[("position", -1)]
    )
    position = (last_token["position"] + 1) if last_token else 1
    
    # Create token
    token_id = f"token_{uuid.uuid4().hex[:12]}"
    qr_data = f"QT:{token_id}:{token_create.venue_id}"
    
    token_data = {
        "token_id": token_id,
        "queue_id": token_create.queue_id,
        "venue_id": token_create.venue_id,
        "user_id": current_user.user_id,
        "position": position,
        "qr_data": qr_data,
        "state": "active",
        "estimated_wait": position * 5,  # 5 minutes per position
        "timestamp": datetime.now(timezone.utc),
        "expires_at": datetime.now(timezone.utc) + timedelta(hours=24)
    }
    await db.tokens.insert_one(token_data)
    
    # Update queue active count
    await db.queues.update_one(
        {"queue_id": token_create.queue_id},
        {"$inc": {"active_tokens": 1}}
    )
    
    # Emit socket event
    await sio.emit('token_created', {
        "token_id": token_id,
        "queue_id": token_create.queue_id,
        "position": position
    })
    
    return Token(**token_data)

@api_router.get("/tokens", response_model=List[Token])
async def get_user_tokens(current_user: User = Depends(require_auth)):
    """Get all tokens for current user"""
    tokens = await db.tokens.find(
        {"user_id": current_user.user_id},
        {"_id": 0}
    ).sort("timestamp", -1).to_list(100)
    return [Token(**t) for t in tokens]

@api_router.get("/tokens/{token_id}", response_model=Token)
async def get_token(token_id: str, current_user: User = Depends(require_auth)):
    """Get token by ID"""
    token = await db.tokens.find_one({"token_id": token_id}, {"_id": 0})
    if not token:
        raise HTTPException(status_code=404, detail="Token not found")
    
    # Check if user owns the token
    if token["user_id"] != current_user.user_id:
        raise HTTPException(status_code=403, detail="Not your token")
    
    return Token(**token)

@api_router.delete("/tokens/{token_id}")
async def cancel_token(token_id: str, current_user: User = Depends(require_auth)):
    """Cancel/forfeit a token"""
    token = await db.tokens.find_one({"token_id": token_id}, {"_id": 0})
    if not token:
        raise HTTPException(status_code=404, detail="Token not found")
    
    if token["user_id"] != current_user.user_id:
        raise HTTPException(status_code=403, detail="Not your token")
    
    # Update token state
    await db.tokens.update_one(
        {"token_id": token_id},
        {"$set": {"state": "forfeited"}}
    )
    
    # Update queue count
    await db.queues.update_one(
        {"queue_id": token["queue_id"]},
        {"$inc": {"active_tokens": -1}}
    )
    
    # Emit socket event
    await sio.emit('token_cancelled', {
        "token_id": token_id,
        "queue_id": token["queue_id"]
    })
    
    return {"message": "Token cancelled successfully"}

# ==================== Transfer Endpoints ====================

@api_router.post("/transfers", response_model=Transfer)
async def create_transfer(transfer: TransferCreate, current_user: User = Depends(require_auth)):
    """Initiate a token transfer"""
    # Verify token ownership
    token = await db.tokens.find_one({"token_id": transfer.token_id}, {"_id": 0})
    if not token:
        raise HTTPException(status_code=404, detail="Token not found")
    
    if token["user_id"] != current_user.user_id:
        raise HTTPException(status_code=403, detail="Not your token")
    
    if token["state"] != "active":
        raise HTTPException(status_code=400, detail="Token is not active")
    
    # Verify recipient exists
    recipient = await db.users.find_one({"user_id": transfer.to_user_id}, {"_id": 0})
    if not recipient:
        raise HTTPException(status_code=404, detail="Recipient not found")
    
    # Create transfer request
    transfer_id = f"transfer_{uuid.uuid4().hex[:12]}"
    transfer_data = {
        "transfer_id": transfer_id,
        "token_id": transfer.token_id,
        "from_user_id": current_user.user_id,
        "to_user_id": transfer.to_user_id,
        "status": "pending",
        "reason": transfer.reason,
        "timestamp": datetime.now(timezone.utc)
    }
    await db.transfers.insert_one(transfer_data)
    
    # Emit socket event
    await sio.emit('transfer_request', {
        "transfer_id": transfer_id,
        "to_user_id": transfer.to_user_id,
        "token_id": transfer.token_id
    })
    
    return Transfer(**transfer_data)

@api_router.get("/transfers", response_model=List[Transfer])
async def get_transfers(current_user: User = Depends(require_auth)):
    """Get all transfers involving current user"""
    transfers = await db.transfers.find({
        "$or": [
            {"from_user_id": current_user.user_id},
            {"to_user_id": current_user.user_id}
        ]
    }, {"_id": 0}).sort("timestamp", -1).to_list(100)
    return [Transfer(**t) for t in transfers]

@api_router.post("/transfers/{transfer_id}/accept")
async def accept_transfer(transfer_id: str, current_user: User = Depends(require_auth)):
    """Accept a transfer request"""
    transfer = await db.transfers.find_one({"transfer_id": transfer_id}, {"_id": 0})
    if not transfer:
        raise HTTPException(status_code=404, detail="Transfer not found")
    
    if transfer["to_user_id"] != current_user.user_id:
        raise HTTPException(status_code=403, detail="Not your transfer request")
    
    if transfer["status"] != "pending":
        raise HTTPException(status_code=400, detail="Transfer already processed")
    
    # Update transfer status
    await db.transfers.update_one(
        {"transfer_id": transfer_id},
        {"$set": {"status": "accepted"}}
    )
    
    # Update token ownership
    await db.tokens.update_one(
        {"token_id": transfer["token_id"]},
        {"$set": {"user_id": current_user.user_id, "state": "transferred"}}
    )
    
    # Emit socket event
    await sio.emit('transfer_completed', {
        "transfer_id": transfer_id,
        "token_id": transfer["token_id"],
        "new_owner": current_user.user_id
    })
    
    return {"message": "Transfer accepted successfully"}

@api_router.post("/transfers/{transfer_id}/decline")
async def decline_transfer(transfer_id: str, current_user: User = Depends(require_auth)):
    """Decline a transfer request"""
    transfer = await db.transfers.find_one({"transfer_id": transfer_id}, {"_id": 0})
    if not transfer:
        raise HTTPException(status_code=404, detail="Transfer not found")
    
    if transfer["to_user_id"] != current_user.user_id:
        raise HTTPException(status_code=403, detail="Not your transfer request")
    
    # Update transfer status
    await db.transfers.update_one(
        {"transfer_id": transfer_id},
        {"$set": {"status": "declined"}}
    )
    
    return {"message": "Transfer declined successfully"}

# ==================== Marketplace Endpoints ====================

@api_router.post("/marketplace/list", response_model=Trade)
async def list_token_for_sale(trade: TradeCreate, current_user: User = Depends(require_auth)):
    """List a token for sale on marketplace"""
    # Verify token ownership
    token = await db.tokens.find_one({"token_id": trade.token_id}, {"_id": 0})
    if not token:
        raise HTTPException(status_code=404, detail="Token not found")
    
    if token["user_id"] != current_user.user_id:
        raise HTTPException(status_code=403, detail="Not your token")
    
    if token["state"] != "active":
        raise HTTPException(status_code=400, detail="Token is not active")
    
    # Check if already listed
    existing = await db.trades.find_one({
        "token_id": trade.token_id,
        "status": "listed"
    }, {"_id": 0})
    
    if existing:
        raise HTTPException(status_code=400, detail="Token already listed for sale")
    
    # Validate price
    venue = await db.venues.find_one({"venue_id": token["venue_id"]}, {"_id": 0})
    if venue:
        min_price = venue.get("price_config", {}).get("min_price", 5)
        max_price = venue.get("price_config", {}).get("max_price", 50)
        if trade.price < min_price or trade.price > max_price:
            raise HTTPException(
                status_code=400,
                detail=f"Price must be between ${min_price} and ${max_price}"
            )
    
    # Create trade listing
    trade_id = f"trade_{uuid.uuid4().hex[:12]}"
    trade_data = {
        "trade_id": trade_id,
        "token_id": trade.token_id,
        "seller_id": current_user.user_id,
        "buyer_id": None,
        "price": trade.price,
        "status": "listed",
        "timestamp": datetime.now(timezone.utc)
    }
    await db.trades.insert_one(trade_data)
    
    # Update token state
    await db.tokens.update_one(
        {"token_id": trade.token_id},
        {"$set": {"state": "listed"}}
    )
    
    # Emit socket event
    await sio.emit('trade_listed', {
        "trade_id": trade_id,
        "token_id": trade.token_id,
        "price": trade.price
    })
    
    return Trade(**trade_data)

@api_router.get("/marketplace/listings", response_model=List[Trade])
async def get_marketplace_listings(venue_id: Optional[str] = None, current_user: User = Depends(require_auth)):
    """Get all active marketplace listings"""
    # Build query
    query = {"status": "listed"}
    
    if venue_id:
        # Get tokens for this venue
        tokens = await db.tokens.find({"venue_id": venue_id}, {"_id": 0}).to_list(1000)
        token_ids = [t["token_id"] for t in tokens]
        query["token_id"] = {"$in": token_ids}
    
    trades = await db.trades.find(query, {"_id": 0}).sort("timestamp", -1).to_list(100)
    return [Trade(**t) for t in trades]

@api_router.post("/marketplace/buy")
async def buy_token(trade_buy: TradeBuy, current_user: User = Depends(require_auth)):
    """Buy a token from marketplace (mock payment)"""
    # Get trade listing
    trade = await db.trades.find_one({"trade_id": trade_buy.trade_id}, {"_id": 0})
    if not trade:
        raise HTTPException(status_code=404, detail="Trade not found")
    
    if trade["status"] != "listed":
        raise HTTPException(status_code=400, detail="Trade no longer available")
    
    if trade["seller_id"] == current_user.user_id:
        raise HTTPException(status_code=400, detail="Cannot buy your own listing")
    
    # Mock payment processing
    logger.info(f"Processing mock payment of ${trade['price']} from {current_user.user_id}")
    
    # Update trade status
    await db.trades.update_one(
        {"trade_id": trade_buy.trade_id},
        {"$set": {
            "buyer_id": current_user.user_id,
            "status": "completed"
        }}
    )
    
    # Transfer token ownership
    await db.tokens.update_one(
        {"token_id": trade["token_id"]},
        {"$set": {
            "user_id": current_user.user_id,
            "state": "active"
        }}
    )
    
    # Emit socket event
    await sio.emit('trade_completed', {
        "trade_id": trade_buy.trade_id,
        "token_id": trade["token_id"],
        "buyer_id": current_user.user_id
    })
    
    return {
        "message": "Purchase successful (mock payment)",
        "token_id": trade["token_id"],
        "amount_paid": trade["price"]
    }

@api_router.delete("/marketplace/{trade_id}")
async def cancel_listing(trade_id: str, current_user: User = Depends(require_auth)):
    """Cancel a marketplace listing"""
    trade = await db.trades.find_one({"trade_id": trade_id}, {"_id": 0})
    if not trade:
        raise HTTPException(status_code=404, detail="Trade not found")
    
    if trade["seller_id"] != current_user.user_id:
        raise HTTPException(status_code=403, detail="Not your listing")
    
    # Update trade and token status
    await db.trades.update_one(
        {"trade_id": trade_id},
        {"$set": {"status": "cancelled"}}
    )
    
    await db.tokens.update_one(
        {"token_id": trade["token_id"]},
        {"$set": {"state": "active"}}
    )
    
    return {"message": "Listing cancelled successfully"}

# ==================== Group Endpoints ====================

@api_router.post("/groups", response_model=Group)
async def create_group(group: GroupCreate, current_user: User = Depends(require_auth)):
    """Create a family/party group"""
    group_id = f"group_{uuid.uuid4().hex[:12]}"
    group_data = {
        "group_id": group_id,
        "name": group.name,
        "member_ids": [current_user.user_id] + group.member_ids,
        "created_by": current_user.user_id,
        "created_at": datetime.now(timezone.utc)
    }
    await db.groups.insert_one(group_data)
    return Group(**group_data)

@api_router.get("/groups", response_model=List[Group])
async def get_groups(current_user: User = Depends(require_auth)):
    """Get all groups user is a member of"""
    groups = await db.groups.find(
        {"member_ids": current_user.user_id},
        {"_id": 0}
    ).to_list(100)
    return [Group(**g) for g in groups]

# ==================== Socket.IO Events ====================

@sio.event
async def connect(sid, environ):
    logger.info(f"Client connected: {sid}")
    await sio.emit('connected', {'sid': sid}, room=sid)

@sio.event
async def disconnect(sid):
    logger.info(f"Client disconnected: {sid}")

@sio.event
async def join_queue_room(sid, data):
    """Join a queue-specific room for real-time updates"""
    queue_id = data.get('queue_id')
    if queue_id:
        sio.enter_room(sid, queue_id)
        logger.info(f"Client {sid} joined queue room: {queue_id}")

@sio.event
async def leave_queue_room(sid, data):
    """Leave a queue-specific room"""
    queue_id = data.get('queue_id')
    if queue_id:
        sio.leave_room(sid, queue_id)
        logger.info(f"Client {sid} left queue room: {queue_id}")

# ==================== Health Check ====================

@api_router.get("/")
async def root():
    return {"message": "Queue Tokenizer API", "status": "active"}

@api_router.get("/health")
async def health_check():
    return {"status": "healthy", "timestamp": datetime.now(timezone.utc).isoformat()}

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
