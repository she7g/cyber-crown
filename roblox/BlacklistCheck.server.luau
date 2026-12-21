-- BlacklistCheck: kicks the players who are blacklisted in the clan (see /blacklist in Discord).
-- Put this in a Script (not a LocalScript) inside ServerScriptService.
--
-- Setup:
--   1. Game Settings > Security > turn on "Allow HTTP Requests".
--   2. Creator Hub > Secrets: create a secret named "ClanApiKey" with the clan's API key (made by /clan regenerate-key)
--      and allow the domain of API_URL for it. The key never appears in the game files this way.
--      If you cannot use secrets, keep the key in a ModuleScript in ServerStorage. Never in a LocalScript or anywhere
--      players can read.
--   3. Set API_URL to the PUBLIC https address of the bot's web server, without a trailing slash.
--      A live game cannot reach localhost, so the bot's web server must be hosted or exposed with a tunnel.

local Players = game:GetService("Players")
local HttpService = game:GetService("HttpService")

local API_URL = "https://your-public-address.example"
local SECRET_NAME = "ClanApiKey"
local DEFAULT_KICK_MESSAGE = "You are blacklisted from this clan."
local ATTEMPTS = 3

-- Returns the answer of the API ({ blacklisted = boolean, displayReason = string? }), or nil when it could not be reached.
local function fetchStatus(userId: number)
	for attempt = 1, ATTEMPTS do
		local requestOk, response = pcall(function()
			return HttpService:RequestAsync({
				Url = `{API_URL}/v1/blacklist/{userId}`,
				Method = "GET",
				Headers = {
					Authorization = HttpService:GetSecret(SECRET_NAME):AddPrefix("Bearer "),
				},
			})
		end)

		if requestOk and response.Success then
			local decoded
			local decodeOk = pcall(function()
				decoded = HttpService:JSONDecode(response.Body)
			end)

			if decodeOk and type(decoded) == "table" then
				return decoded
			end
		end

		if attempt < ATTEMPTS then
			task.wait(attempt * 2)
		end
	end

	return nil
end

local function check(player: Player)
	local status = fetchStatus(player.UserId)

	if status == nil then
		-- Fail open: when the API cannot be reached, nobody is kicked by mistake.
		warn(`BlacklistCheck: could not check {player.Name} ({player.UserId})`)
		return
	end

	if status.blacklisted and player.Parent == Players then
		player:Kick(status.displayReason or DEFAULT_KICK_MESSAGE)
	end
end

Players.PlayerAdded:Connect(check)

-- Players who joined before this script started running.
for _, player in Players:GetPlayers() do
	task.spawn(check, player)
end
