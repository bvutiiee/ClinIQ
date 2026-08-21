# Auth Testing Playbook (Emergent Google Auth)

## Backend: seed a test session directly in Mongo

```bash
mongosh --eval "
use('cliniq');
var userId = 'user_test_' + Date.now();
var token  = 'test_token_' + Date.now();
db.users.insertOne({
  user_id: userId,
  email:   'test.user.' + Date.now() + '@example.com',
  name:    'Test Doctor',
  picture: 'https://via.placeholder.com/150',
  created_at: new Date()
});
db.user_sessions.insertOne({
  user_id: userId,
  session_token: token,
  expires_at: new Date(Date.now() + 7*24*60*60*1000),
  created_at: new Date()
});
print('user_id=' + userId);
print('session_token=' + token);
"
```

## Cookie for browser tests

```python
await page.context.add_cookies([{
    "name": "session_token",
    "value": TOKEN,
    "domain": "voice-profiler-1.preview.emergentagent.com",
    "path": "/",
    "httpOnly": True,
    "secure": True,
    "sameSite": "None",
}])
```

## API smoke

- `GET /api/auth/me` with `Authorization: Bearer <token>` OR the cookie above → 200 + user payload
- `GET /api/auth/me` with nothing → 401
- `POST /api/sessions` with no auth AND `AUTH_REQUIRED=true` → 401
- `POST /api/sessions` with valid session → 200; created session's `doctor_id` equals the user's `user_id`

## Frontend gates

- Visit `/` while unauthenticated with `AUTH_REQUIRED=true` → auto-redirect to `/login`
- Login page shows a Google button → clicking sends the user to `https://auth.emergentagent.com/?redirect=…`
- After redirect: URL fragment `#session_id=…` is captured, `POST /api/auth/login` succeeds, user lands on `/`
- Sidebar chip renders the authenticated user's name + picture
- Sign-out clears the cookie + redirects to `/login`

## Cleanup

```bash
mongosh --eval "
use('cliniq');
db.users.deleteMany({email: /test\.user\./});
db.user_sessions.deleteMany({session_token: /test_token/});
"
```
