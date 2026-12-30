-- this file rotates me around a certain point so that gifs of models for the loading screen can be loaded
-- thanks claude
if not SERVER then return end

local center
-- frames saved per second of the finished GIF, 0 = preview without saving
local fpsVar = CreateConVar("orbit_fps", "30", FCVAR_NONE, "Orbit capture FPS (0 = preview)", 0, 30)

local function allowed(ply)
    return IsValid(ply) and ply:IsSuperAdmin()
end

local function place(ply)
    local o = ply.orbit
    local radius = ply.orbitRadius or o.radius
    local yaw = math.rad(o.startYaw + o.turned * o.dir)
    local pos = center + Vector(math.cos(yaw) * radius, math.sin(yaw) * radius, o.height)
    ply:SetPos(pos - ply:GetViewOffset()) -- SetPos moves the feet, so offset to the eyes
    ply:SetEyeAngles((center - pos):Angle())
    ply:SetLocalVelocity(vector_origin)
end

concommand.Add("orbit_center", function(ply)
    if not allowed(ply) then return end
    local tr = ply:GetEyeTrace()
    center = IsValid(tr.Entity) and tr.Entity:WorldSpaceCenter() or tr.HitPos
    ply:ChatPrint("Orbit point set.")
end)

-- orbit_radius [units], 0 = use the distance you are standing at
concommand.Add("orbit_radius", function(ply, _, args)
    if not allowed(ply) then return end
    local radius = tonumber(args[1])
    if radius then ply.orbitRadius = radius > 0 and radius or nil end
end)

-- orbit_start [degrees per second], negative spins the other way
concommand.Add("orbit_start", function(ply, _, args)
    if not allowed(ply) then return end
    if not center then ply:ChatPrint("Run orbit_center first.") return end

    local speed = tonumber(args[1]) or 30
    if speed == 0 then return end

    local offset = ply:EyePos() - center
    ply.orbit = {
        radius = offset:Length2D(),
        height = offset.z,
        startYaw = math.deg(math.atan2(offset.y, offset.x)),
        speed = math.abs(speed),
        dir = speed > 0 and 1 or -1,
        turned = 0,
        nextStep = CurTime() + 3 -- time to close the console
    }
    place(ply)
end)

concommand.Add("orbit_stop", function(ply)
    if IsValid(ply) then ply.orbit = nil end
end)

hook.Add("Think", "orbit_think", function()
    for _, ply in ipairs(player.GetAll()) do
        local o = ply.orbit
        if o then
            ply:SetLocalVelocity(vector_origin)

            if CurTime() >= o.nextStep then
                local fps = fpsVar:GetFloat()
                local step

                if fps > 0 then
                    -- Save the current view, then move on by exactly one frame
                    ply:ConCommand("jpeg_transparentworld")
                    step = o.speed / fps
                    o.nextStep = CurTime() + 1 / fps
                else
                    step = o.speed * FrameTime()
                end

                o.turned = o.turned + step

                if o.turned >= 359.99 then
                    ply.orbit = nil
                    ply:ChatPrint("Orbit finished.")
                else
                    place(ply)
                end
            end
        end
    end
end)
