-- this file rotates me around a certain point so that gifs of models for the loading screen can be loaded
-- thanks claude
if not SERVER then return end

local center

concommand.Add("orbit_center", function(ply)
    if not IsValid(ply) or not ply:IsSuperAdmin() then return end
    local tr = ply:GetEyeTrace()
    center = IsValid(tr.Entity) and tr.Entity:WorldSpaceCenter() or tr.HitPos
    ply:ChatPrint("Orbit point set.")
end)

-- orbit_start [degrees per second], run again to change speed
concommand.Add("orbit_start", function(ply, _, args)
    if not IsValid(ply) or not ply:IsSuperAdmin() then return end
    if not center then ply:ChatPrint("Run orbit_center first.") return end

    ply.orbitSpeed = tonumber(args[1]) or 30

    if not ply.orbit then
        local offset = ply:EyePos() - center
        ply.orbit = {
            radius = offset:Length2D(),
            height = offset.z,
            yaw = math.atan2(offset.y, offset.x)
        }
    end
end)

-- orbit_radius [units], use while orbiting
concommand.Add("orbit_radius", function(ply, _, args)
    if not IsValid(ply) or not ply.orbit then return end
    local radius = tonumber(args[1])
    if radius then ply.orbit.radius = math.max(radius, 1) end
end)

concommand.Add("orbit_stop", function(ply)
    if IsValid(ply) then ply.orbit = nil end
end)

hook.Add("Think", "orbit_think", function()
    for _, ply in ipairs(player.GetAll()) do
        local o = ply.orbit
        if o then
            o.yaw = o.yaw + math.rad(ply.orbitSpeed) * FrameTime()

            local pos = center + Vector(math.cos(o.yaw) * o.radius, math.sin(o.yaw) * o.radius, o.height)
            ply:SetPos(pos - ply:GetViewOffset()) -- SetPos moves the feet, so offset to the eyes
            ply:SetEyeAngles((center - pos):Angle())
            ply:SetLocalVelocity(vector_origin)
        end
    end
end)
