--local playr = 2
if IsValid(revolver) then revolver:Remove() end
local Offsets = {
    ["models/weapons/c_pistol.mdl"] = {
        Pos = Vector(-20, 6.85, -9),
        Angs = Angle(-35, -4, 0),
        Sequence = ACT_VM_PRIMARYATTACK,
        Cycle = 0
    },
    ["models/weapons/c_shotgun.mdl"] = {
        Pos = Vector(-27, 11.5, 5),
        Angs = Angle(4, 0, -11),
        Sequence = ACT_VM_RELOAD,
        Cycle = 0.1,
    },
    ["models/weapons/c_357.mdl"] = {
        Pos = Vector(-18, 9, 1),
        Angs = Angle(-15, -20, 0),
        Sequence = ACT_VM_RELOAD,
        Cycle = 0.459,
    },
    ["models/weapons/c_irifle.mdl"] = {
        Pos = Vector(-25, 6.5, 5),
        Angs = Angle(0, -0, 0),
        Sequence = ACT_VM_RELOAD,
        Cycle = 0.1,
    },
    ["models/items/ammocrate_smg2.mdl"] = {
        Pos = Vector(0, 0, -3),
        Angs = Angle(0, 90, 0),
        Sequence = 1,
        Cycle = 0.1,
    },
    ["models/items/357ammobox.mdl"] = {
        Pos = Vector(0, 0, -1.8),
        Angs = Angle(0, 90, 0),
        Sequence = 1,
        Cycle = 0.1,
    }
}

local model = "models/items/357ammobox.mdl"
revolver = ClientsideModel(model, RENDERGROUP_VIEWMODEL)
PrintTable(revolver:GetSequenceList())
for _, ent in ents.Iterator() do
    if ent:GetModel() == "models/hunter/blocks/cube025x025x025.mdl" then --
        cube = ent
        cube:SetAngles(Angle(0, 0, 0))
        cube:SetNoDraw(true)
    elseif ent:GetClass() == "func_brush" then
        ent:SetNoDraw(true)
    elseif ent:GetClass() == "gmod_lamp" then
        --ent:SetColor(Color(255, 255, 255, 0))
        ent:SetNoDraw(true)
        ent:SetRenderMode(RENDERMODE_TRANSCOLOR)
    end
end

revolver:SetPos(cube:GetPos() + Offsets[model]["Pos"])
revolver:SetAngles(Offsets[model]["Angs"])
matproxy.Add({
    name = "PlayerWeaponColor",
    init = function(self, mat, values) self.ResultTo = values.resultvar end,
    bind = function(self, mat, ent)
        if not IsValid(ent) then return end
        local col = ent.WeaponColor
        if not col then
            local owner = ent:GetOwner()
            if not IsValid(owner) or not owner:IsPlayer() then return end
            col = owner:GetWeaponColor()
        end

        mat:SetVector(self.ResultTo, col)
    end
})

local seq = revolver:SelectWeightedSequence(Offsets[model]["Sequence"])
print("reload sequence:", seq, revolver:GetSequenceName(seq))
revolver:ResetSequence(seq)
revolver:ResetSequence(1)
hook.Add("Think", "FreezeRevolverAnimation", function()
    if IsValid(revolver) then
        revolver:SetPlaybackRate(0)
        revolver:SetCycle(Offsets[model]["Cycle"])
    end
end)
