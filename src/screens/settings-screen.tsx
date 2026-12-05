import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import {
  Settings,
  Building,
  Users,
  Bell,
  DollarSign,
  Database,
  Shield,
  Download,
  Upload,
  Save,
  AlertTriangle,
  Check,
  Mail,
  Smartphone,
} from "lucide-react"

export function SettingsScreen() {
  const [settings, setSettings] = useState({
    // Configuración de empresa
    companyName: "Mi Empresa S.A.",
    companyAddress: "Av. Corrientes 1234, CABA",
    companyPhone: "+54 11 4321-5678",
    companyEmail: "info@miempresa.com",
    taxId: "30-12345678-9",

    // Configuración de sistema
    currency: "ARS",
    taxRate: "21",
    lowStockThreshold: "5",
    autoReorder: true,

    // Notificaciones
    emailNotifications: true,
    smsNotifications: false,
    lowStockAlerts: true,
    orderStatusUpdates: true,

    // Backup
    autoBackup: true,
    backupFrequency: "daily",

    // Usuarios
    maxUsers: "10",
    sessionTimeout: "30",
  })

  const handleSettingChange = (key: string, value: string | boolean) => {
    setSettings((prev) => ({
      ...prev,
      [key]: value,
    }))
  }

  const handleSave = () => {
    console.log("Saving settings:", settings)
    // Aquí guardarías la configuración
  }

  const handleExport = () => {
    console.log("Exporting data...")
    // Lógica de exportación
  }

  const handleImport = () => {
    console.log("Importing data...")
    // Lógica de importación
  }

  return (
    <div className="px-4 py-6 md:px-8 md:py-7 space-y-6 overflow-auto h-full">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight tabular tracking-tight text-foreground">Configuración</h1>
        <Button onClick={handleSave} className="bg-primary hover:bg-primary/90">
          <Save className="w-4 h-4 mr-2" />
          Guardar cambios
        </Button>
      </div>

      <Tabs defaultValue="company" className="space-y-6">
        <TabsList className="grid w-full grid-cols-6">
          <TabsTrigger value="company">Empresa</TabsTrigger>
          <TabsTrigger value="system">Sistema</TabsTrigger>
          <TabsTrigger value="users">Usuarios</TabsTrigger>
          <TabsTrigger value="notifications">Notificaciones</TabsTrigger>
          <TabsTrigger value="backup">Backup</TabsTrigger>
          <TabsTrigger value="security">Seguridad</TabsTrigger>
        </TabsList>

        {/* Configuración de Empresa */}
        <TabsContent value="company" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Building className="w-5 h-5" />
                Información de la empresa
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="companyName">Nombre de la empresa</Label>
                  <Input
                    id="companyName"
                    value={settings.companyName}
                    onChange={(e) => handleSettingChange("companyName", e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="taxId">CUIT</Label>
                  <Input
                    id="taxId"
                    value={settings.taxId}
                    onChange={(e) => handleSettingChange("taxId", e.target.value)}
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="companyAddress">Dirección</Label>
                <Textarea
                  id="companyAddress"
                  value={settings.companyAddress}
                  onChange={(e) => handleSettingChange("companyAddress", e.target.value)}
                  rows={2}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="companyPhone">Teléfono</Label>
                  <Input
                    id="companyPhone"
                    value={settings.companyPhone}
                    onChange={(e) => handleSettingChange("companyPhone", e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="companyEmail">Email</Label>
                  <Input
                    id="companyEmail"
                    type="email"
                    value={settings.companyEmail}
                    onChange={(e) => handleSettingChange("companyEmail", e.target.value)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Configuración del Sistema */}
        <TabsContent value="system" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <DollarSign className="w-5 h-5" />
                  Configuración financiera
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="currency">Moneda</Label>
                  <Select value={settings.currency} onValueChange={(value) => handleSettingChange("currency", value)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ARS">Peso argentino (ARS)</SelectItem>
                      <SelectItem value="USD">Dólar estadounidense (USD)</SelectItem>
                      <SelectItem value="EUR">Euro (EUR)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="taxRate">Tasa de IVA (%)</Label>
                  <Input
                    id="taxRate"
                    type="number"
                    value={settings.taxRate}
                    onChange={(e) => handleSettingChange("taxRate", e.target.value)}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Settings className="w-5 h-5" />
                  Configuración de inventario
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="lowStockThreshold">Umbral de stock bajo</Label>
                  <Input
                    id="lowStockThreshold"
                    type="number"
                    value={settings.lowStockThreshold}
                    onChange={(e) => handleSettingChange("lowStockThreshold", e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground mt-1">Cantidad mínima antes de mostrar alerta</p>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <Label>Reorden automático</Label>
                    <p className="text-xs text-muted-foreground">Crear órdenes automáticamente cuando el stock esté bajo</p>
                  </div>
                  <Switch
                    checked={settings.autoReorder}
                    onCheckedChange={(checked) => handleSettingChange("autoReorder", checked)}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Gestión de Usuarios */}
        <TabsContent value="users" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Users className="w-5 h-5" />
                Configuración de usuarios
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="maxUsers">Máximo de usuarios</Label>
                  <Input
                    id="maxUsers"
                    type="number"
                    value={settings.maxUsers}
                    onChange={(e) => handleSettingChange("maxUsers", e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="sessionTimeout">Tiempo de sesión (minutos)</Label>
                  <Input
                    id="sessionTimeout"
                    type="number"
                    value={settings.sessionTimeout}
                    onChange={(e) => handleSettingChange("sessionTimeout", e.target.value)}
                  />
                </div>
              </div>

              <Separator />

              <div>
                <h3 className="font-semibold text-foreground mb-3">Usuarios activos</h3>
                <div className="space-y-2">
                  <div className="flex items-center justify-between p-3 border rounded-lg">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-success-soft rounded-full flex items-center justify-center">
                        <span className="text-sm font-semibold text-success">AD</span>
                      </div>
                      <div>
                        <p className="font-medium">Admin Principal</p>
                        <p className="text-sm text-muted-foreground">admin@empresa.com</p>
                      </div>
                    </div>
                    <Badge className="bg-success-soft text-success hover:bg-success-soft">Administrador</Badge>
                  </div>
                  <div className="flex items-center justify-between p-3 border rounded-lg">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-info-soft rounded-full flex items-center justify-center">
                        <span className="text-sm font-semibold text-info">JD</span>
                      </div>
                      <div>
                        <p className="font-medium">Juan Pérez</p>
                        <p className="text-sm text-muted-foreground">juan@empresa.com</p>
                      </div>
                    </div>
                    <Badge variant="outline">Operador</Badge>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Notificaciones */}
        <TabsContent value="notifications" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Bell className="w-5 h-5" />
                Configuración de notificaciones
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Mail className="w-5 h-5 text-muted-foreground" />
                    <div>
                      <Label>Notificaciones por email</Label>
                      <p className="text-xs text-muted-foreground">Recibir alertas por correo electrónico</p>
                    </div>
                  </div>
                  <Switch
                    checked={settings.emailNotifications}
                    onCheckedChange={(checked) => handleSettingChange("emailNotifications", checked)}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Smartphone className="w-5 h-5 text-muted-foreground" />
                    <div>
                      <Label>Notificaciones SMS</Label>
                      <p className="text-xs text-muted-foreground">Recibir alertas por mensaje de texto</p>
                    </div>
                  </div>
                  <Switch
                    checked={settings.smsNotifications}
                    onCheckedChange={(checked) => handleSettingChange("smsNotifications", checked)}
                  />
                </div>

                <Separator />

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <AlertTriangle className="w-5 h-5 text-destructive" />
                    <div>
                      <Label>Alertas de stock bajo</Label>
                      <p className="text-xs text-muted-foreground">Notificar cuando los productos tengan stock bajo</p>
                    </div>
                  </div>
                  <Switch
                    checked={settings.lowStockAlerts}
                    onCheckedChange={(checked) => handleSettingChange("lowStockAlerts", checked)}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Check className="w-5 h-5 text-success" />
                    <div>
                      <Label>Actualizaciones de órdenes</Label>
                      <p className="text-xs text-muted-foreground">Notificar cambios en el estado de las órdenes</p>
                    </div>
                  </div>
                  <Switch
                    checked={settings.orderStatusUpdates}
                    onCheckedChange={(checked) => handleSettingChange("orderStatusUpdates", checked)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Backup y Exportación */}
        <TabsContent value="backup" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Database className="w-5 h-5" />
                  Backup automático
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <Label>Backup automático</Label>
                    <p className="text-xs text-muted-foreground">Crear copias de seguridad automáticamente</p>
                  </div>
                  <Switch
                    checked={settings.autoBackup}
                    onCheckedChange={(checked) => handleSettingChange("autoBackup", checked)}
                  />
                </div>

                <div>
                  <Label htmlFor="backupFrequency">Frecuencia de backup</Label>
                  <Select
                    value={settings.backupFrequency}
                    onValueChange={(value) => handleSettingChange("backupFrequency", value)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="daily">Diario</SelectItem>
                      <SelectItem value="weekly">Semanal</SelectItem>
                      <SelectItem value="monthly">Mensual</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="pt-4">
                  <p className="text-sm text-muted-foreground mb-2">Último backup: 15/01/2024 - 14:30</p>
                  <Button variant="outline" className="w-full bg-transparent">
                    <Database className="w-4 h-4 mr-2" />
                    Crear backup ahora
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Upload className="w-5 h-5" />
                  Importar y exportar datos
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label>Exportar datos</Label>
                  <p className="text-xs text-muted-foreground mb-3">Descargar todos los datos en formato Excel</p>
                  <Button onClick={handleExport} variant="outline" className="w-full bg-transparent">
                    <Download className="w-4 h-4 mr-2" />
                    Exportar datos
                  </Button>
                </div>

                <Separator />

                <div>
                  <Label>Importar datos</Label>
                  <p className="text-xs text-muted-foreground mb-3">Cargar datos desde archivo Excel</p>
                  <Button onClick={handleImport} variant="outline" className="w-full bg-transparent">
                    <Upload className="w-4 h-4 mr-2" />
                    Importar datos
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Seguridad */}
        <TabsContent value="security" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Shield className="w-5 h-5" />
                Configuración de seguridad
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <h3 className="font-semibold text-foreground">Políticas de contraseña</h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-success" />
                      <span>Mínimo 8 caracteres</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-success" />
                      <span>Al menos una mayúscula</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-success" />
                      <span>Al menos un número</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-success" />
                      <span>Al menos un carácter especial</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <h3 className="font-semibold text-foreground">Actividad reciente</h3>
                  <div className="space-y-2">
                    <div className="text-sm p-2 bg-muted rounded">
                      <p className="font-medium">Inicio de sesión exitoso</p>
                      <p className="text-muted-foreground">Hoy, 14:30 - IP: 192.168.1.100</p>
                    </div>
                    <div className="text-sm p-2 bg-muted rounded">
                      <p className="font-medium">Cambio de configuración</p>
                      <p className="text-muted-foreground">Ayer, 16:45 - Usuario: Admin</p>
                    </div>
                  </div>
                </div>
              </div>

              <Separator />

              <div className="flex justify-between items-center">
                <div>
                  <h3 className="font-semibold text-foreground">Autenticación de dos factores</h3>
                  <p className="text-sm text-muted-foreground">Agregá una capa extra de seguridad a tu cuenta</p>
                </div>
                <Button variant="outline">Configurar 2FA</Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
